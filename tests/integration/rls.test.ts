import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import type { PoolClient } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createTenantDb, WorkspaceNotFoundError } from "@/lib/db/context";
import { assertRestrictedRole } from "@/lib/db/role-check";
import { invitations, memberships, workspaces } from "@/lib/db/schema";
import { createPool } from "./database";

const owner = createPool("owner");
const app = createPool("app");
const auth = createPool("auth");
const tenant = createTenantDb(app);

interface Fixture {
  a: string;
  b: string;
  adminA: string;
  memberA: string;
  viewerA: string;
  adminB: string;
  /** Admin in A, viewer in B. */
  both: string;
  invitationB: string;
}
let f: Fixture;

const DENIED = { code: "42501" };

async function user(name: string): Promise<string> {
  const { rows } = await owner.query<{ id: string }>(
    "insert into users (name, email, email_verified) values ($1, $2, true) returning id",
    [name, `${name}@example.test`],
  );
  return rows[0]!.id;
}
async function workspace(slug: string): Promise<string> {
  const { rows } = await owner.query<{ id: string }>(
    "insert into workspaces (slug, name) values ($1, $1) returning id",
    [slug],
  );
  return rows[0]!.id;
}
const join = (ws: string, userId: string, role: string) =>
  owner.query("insert into memberships (workspace_id, user_id, role) values ($1, $2, $3)", [ws, userId, role]);
async function invite(ws: string, by: string, email: string, token: string, expires = "7 days"): Promise<string> {
  const { rows } = await owner.query<{ id: string }>(
    `insert into invitations (workspace_id, email, role, token_hash, expires_at, invited_by)
     values ($1, $2, 'member', $3, now() + $4::interval, $5) returning id`,
    [ws, email, token, expires, by],
  );
  return rows[0]!.id;
}

/** Raw plank_app transaction with any context, as if application code were buggy. */
async function as<T>(userId: string | null, ws: string | null, fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const client = await app.connect();
  try {
    await client.query("begin");
    await client.query("select set_config('app.user_id', $1, true), set_config('app.workspace_id', $2, true)", [
      userId ?? "",
      ws ?? "",
    ]);
    const result = await fn(client);
    await client.query("commit");
    return result;
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
}
const count = (c: PoolClient, text: string, params: unknown[] = []) => c.query(text, params).then((r) => r.rowCount);

beforeEach(async () => {
  await owner.query("truncate workspaces, users, rate_limits, verifications cascade");
  const [a, b] = [await workspace("alpha"), await workspace("bravo")];
  const [adminA, memberA, viewerA, adminB, both] = [
    await user("admin-a"),
    await user("member-a"),
    await user("viewer-a"),
    await user("admin-b"),
    await user("both"),
  ];
  await join(a, adminA, "admin");
  await join(a, memberA, "member");
  await join(a, viewerA, "viewer");
  await join(a, both, "admin");
  await join(b, adminB, "admin");
  await join(b, both, "viewer");
  const invitationB = await invite(b, adminB, "guest@example.test", "hash-b");
  f = { a, b, adminA, memberA, viewerA, adminB, both, invitationB };
});
afterAll(() => Promise.all([owner.end(), app.end(), auth.end()]));

describe("cross-workspace isolation", () => {
  // Every way a request could be wrongly scoped: own context, and B's context without membership.
  it.each(["own", "forged"] as const)("hides and protects workspace B with %s context", async (kind) => {
    await as(f.adminA, kind === "own" ? f.a : f.b, async (c) => {
      expect(await count(c, "select id from workspaces where id = $1", [f.b])).toBe(0);
      expect(await count(c, "select user_id from memberships where workspace_id = $1", [f.b])).toBe(0);
      expect(await count(c, "select id from invitations where workspace_id = $1", [f.b])).toBe(0);
      expect(await count(c, "select id from users where id = $1", [f.adminB])).toBe(0);

      expect(await count(c, "update workspaces set name = 'x' where id = $1", [f.b])).toBe(0);
      expect(await count(c, "update memberships set role = 'viewer' where workspace_id = $1", [f.b])).toBe(0);
      expect(await count(c, "delete from memberships where workspace_id = $1", [f.b])).toBe(0);
      expect(await count(c, "delete from invitations where id = $1", [f.invitationB])).toBe(0);
    });
  });

  it.each(["own", "forged"] as const)("rejects inserts into workspace B with %s context", async (kind) => {
    const ws = kind === "own" ? f.a : f.b;
    await expect(
      as(f.adminA, ws, (c) =>
        c.query(
          `insert into invitations (workspace_id, email, role, token_hash, expires_at, invited_by)
           values ($1, 'x@example.test', 'admin', 'x', now(), $2)`,
          [f.b, f.adminA],
        ),
      ),
    ).rejects.toMatchObject(DENIED);
    await expect(
      as(f.adminA, ws, (c) =>
        c.query("insert into memberships (workspace_id, user_id, role) values ($1, $2, 'admin')", [f.b, f.adminA]),
      ),
    ).rejects.toMatchObject(DENIED);
  });

  it("does not allow rows to move between workspaces", async () => {
    for (const table of ["memberships", "invitations"]) {
      await expect(
        as(f.adminA, f.a, (c) => c.query(`update ${table} set workspace_id = $1`, [f.b])),
      ).rejects.toMatchObject(DENIED);
    }
    // Even with the column privilege, the policy's WITH CHECK refuses the move.
    await owner.query("grant update (workspace_id) on memberships to plank_app");
    try {
      await expect(
        as(f.adminA, f.a, (c) =>
          c.query("update memberships set workspace_id = $1 where user_id = $2", [f.b, f.memberA]),
        ),
      ).rejects.toMatchObject(DENIED);
    } finally {
      await owner.query("revoke update (workspace_id) on memberships from plank_app");
    }
  });

  it("applies the role held in the active workspace, not a role held elsewhere", async () => {
    await as(f.both, f.b, async (c) => {
      expect(await count(c, "select user_id from memberships where workspace_id = $1", [f.b])).toBe(2);
      expect(await count(c, "update workspaces set name = 'x' where id = $1", [f.b])).toBe(0);
      expect(await count(c, "update workspaces set name = 'x' where id = $1", [f.a])).toBe(0);
      expect(await count(c, "delete from memberships")).toBe(0);
    });
  });

  it("shows other workspaces' membership to a shared user only for themselves", async () => {
    await as(f.both, f.a, async (c) => {
      expect(await count(c, "select 1 from memberships where workspace_id = $1", [f.b])).toBe(1);
      expect(await count(c, "select 1 from users where id = $1", [f.adminB])).toBe(0);
    });
  });
});

describe("request context", () => {
  it("returns nothing when no context is set", async () => {
    for (const table of ["workspaces", "memberships", "invitations", "users"]) {
      expect((await app.query(`select id from ${table === "memberships" ? "(select user_id id from memberships) m" : table}`)).rowCount).toBe(0);
    }
  });

  it("does not survive on a reused connection, after commit or rollback", async () => {
    const single = createPool("app", 1);
    try {
      const db = createTenantDb(single);
      await db.withWorkspace(f.adminA, "alpha", async ({ db: tx }) => {
        expect(await tx.select({ id: workspaces.id }).from(workspaces)).toHaveLength(1);
      });
      expect((await single.query("select id from workspaces")).rowCount).toBe(0);
      await expect(
        db.withWorkspace(f.adminA, "alpha", () => Promise.reject(new Error("boom"))),
      ).rejects.toThrow("boom");
      expect((await single.query("select id from workspaces")).rowCount).toBe(0);
    } finally {
      await single.end();
    }
  });

  it("rejects a workspace the user is not in, exactly like one that does not exist", async () => {
    const run = (slug: string) => tenant.withWorkspace(f.adminA, slug, async () => "reached");
    await expect(run("bravo")).rejects.toBeInstanceOf(WorkspaceNotFoundError);
    await expect(run("missing")).rejects.toBeInstanceOf(WorkspaceNotFoundError);
  });
});

describe("roles", () => {
  it.each(["memberA", "viewerA"] as const)("%s cannot change roles, members, settings or invitations", async (who) => {
    await as(f[who], f.a, async (c) => {
      expect(await count(c, "select 1 from memberships")).toBe(4);
      expect(await count(c, "select id from invitations")).toBe(0);
      expect(await count(c, "update memberships set role = 'admin' where user_id = $1", [f[who]])).toBe(0);
      expect(await count(c, "update memberships set role = 'viewer' where user_id <> $1", [f[who]])).toBe(0);
      expect(await count(c, "delete from memberships")).toBe(0);
      expect(await count(c, "update workspaces set name = 'x'")).toBe(0);
    });
    await expect(
      as(f[who], f.a, (c) =>
        c.query(
          `insert into invitations (workspace_id, email, role, token_hash, expires_at, invited_by)
           values ($1, 'x@example.test', 'admin', 'x', now(), $2)`,
          [f.a, f[who]],
        ),
      ),
    ).rejects.toMatchObject(DENIED);
  });

  it("lets admins manage their own workspace", async () => {
    await tenant.withWorkspace(f.adminA, "alpha", async ({ db, workspace: ws }) => {
      await db.update(workspaces).set({ name: "Renamed" }).where(eq(workspaces.id, ws.id));
      await db.update(memberships).set({ role: "viewer" }).where(eq(memberships.userId, f.memberA));
      await db.insert(invitations).values({
        workspaceId: ws.id,
        email: "new@example.test",
        role: "viewer",
        tokenHash: "hash-new",
        expiresAt: new Date(Date.now() + 1000),
        invitedBy: f.adminA,
      });
    });
    const { rows } = await owner.query("select role from memberships where user_id = $1", [f.memberA]);
    expect(rows).toEqual([{ role: "viewer" }]);
    expect((await owner.query("select 1 from workspaces where name = 'Renamed'")).rowCount).toBe(1);
  });

  it("does not let an admin attribute an invitation to someone else", async () => {
    await expect(
      as(f.adminA, f.a, (c) =>
        c.query(
          `insert into invitations (workspace_id, email, role, token_hash, expires_at, invited_by)
           values ($1, 'x@example.test', 'admin', 'x', now(), $2)`,
          [f.a, f.memberA],
        ),
      ),
    ).rejects.toMatchObject(DENIED);
  });

  it("ends access on the next request after removal", async () => {
    const read = () => tenant.withWorkspace(f.memberA, "alpha", async ({ role }) => role);
    expect(await read()).toBe("member");
    await as(f.adminA, f.a, (c) => c.query("delete from memberships where user_id = $1", [f.memberA]));
    await expect(read()).rejects.toBeInstanceOf(WorkspaceNotFoundError);
  });

  it("lets people rename only themselves", async () => {
    await as(f.adminA, f.a, async (c) => {
      expect(await count(c, "update users set name = 'Me' where id = $1", [f.adminA])).toBe(1);
      expect(await count(c, "update users set name = 'x' where id = $1", [f.memberA])).toBe(0);
    });
    await expect(as(f.adminA, f.a, (c) => c.query("update users set email = 'x@x.test'"))).rejects.toMatchObject(DENIED);
  });
});

describe("last admin", () => {
  const LAST = { constraint: "memberships_keep_last_admin" };

  it("cannot be removed or demoted", async () => {
    await owner.query("delete from memberships where user_id = $1", [f.both]);
    await expect(as(f.adminA, f.a, (c) => c.query("delete from memberships where user_id = $1", [f.adminA]))).rejects.toMatchObject(LAST);
    await expect(
      as(f.adminA, f.a, (c) => c.query("update memberships set role = 'member' where user_id = $1", [f.adminA])),
    ).rejects.toMatchObject(LAST);
  });

  it("survives two admins demoting each other at the same time", async () => {
    const demote = (by: string, target: string) =>
      as(by, f.a, async (c) => {
        await c.query("update memberships set role = 'member' where user_id = $1", [target]);
        await c.query("select pg_sleep(0.2)");
      });
    const results = await Promise.allSettled([demote(f.adminA, f.both), demote(f.both, f.adminA)]);
    expect(results.filter((r) => r.status === "fulfilled").length).toBeLessThanOrEqual(1);
    const { rowCount } = await owner.query("select 1 from memberships where workspace_id = $1 and role = 'admin'", [f.a]);
    expect(rowCount).toBeGreaterThanOrEqual(1);
  });

  it("does not block deleting a whole workspace", async () => {
    await owner.query("delete from workspaces where id = $1", [f.a]);
    expect((await owner.query("select 1 from memberships where workspace_id = $1", [f.a])).rowCount).toBe(0);
  });
});

describe("workspace creation", () => {
  const create = (userId: string) =>
    as(userId, null, (c) => c.query("select app.create_workspace('charlie', 'Charlie', 'kelp') as id"));

  it("is limited to operators, who become admin of the new workspace only", async () => {
    await expect(create(f.adminA)).rejects.toMatchObject(DENIED);
    await owner.query("insert into instance_operators (user_id) values ($1)", [f.adminA]);
    await create(f.adminA);
    expect(await tenant.withWorkspace(f.adminA, "charlie", async ({ role }) => role)).toBe("admin");
    await expect(tenant.withWorkspace(f.adminA, "bravo", async () => null)).rejects.toBeInstanceOf(WorkspaceNotFoundError);
    await expect(
      as(f.adminA, f.a, (c) => c.query("insert into workspaces (slug, name) values ('delta', 'Delta')")),
    ).rejects.toMatchObject(DENIED);
  });
});

describe("invitations", () => {
  const accept = async (userId: string | null, token: string) =>
    (await as(userId, null, (c) => c.query<{ slug: string | null }>("select app.accept_invitation($1) as slug", [token])))
      .rows[0]!.slug;

  it("admits only the invited, verified address, once", async () => {
    const guest = await user("guest");
    expect(await accept(f.adminA, "hash-b")).toBeNull();
    expect(await accept(null, "hash-b")).toBeNull();
    await owner.query("update users set email_verified = false where id = $1", [guest]);
    expect(await accept(guest, "hash-b")).toBeNull();
    await owner.query("update users set email_verified = true where id = $1", [guest]);
    expect(await accept(guest, "hash-b")).toBe("bravo");
    expect(await tenant.withWorkspace(guest, "bravo", async ({ role }) => role)).toBe("member");
    expect(await accept(guest, "hash-b")).toBeNull();
  });

  it("refuses expired tokens", async () => {
    await invite(f.b, f.adminB, "late@example.test", "hash-late", "-1 minute");
    expect(await accept(await user("late"), "hash-late")).toBeNull();
    const preview = await as(null, null, (c) => c.query("select * from app.preview_invitation('hash-late')"));
    expect(preview.rowCount).toBe(0);
  });

  it("does not change the role of an existing member", async () => {
    await invite(f.b, f.adminB, "both@example.test", "hash-both");
    expect(await accept(f.both, "hash-both")).toBe("bravo");
    expect(await tenant.withWorkspace(f.both, "bravo", async ({ role }) => role)).toBe("viewer");
  });

  it("cannot be created already accepted", async () => {
    await expect(
      as(f.adminB, f.b, (c) =>
        c.query(
          `insert into invitations (workspace_id, email, role, token_hash, expires_at, invited_by, accepted_at)
           values ($1, 'x@example.test', 'admin', 'x', now(), $2, now())`,
          [f.b, f.adminB],
        ),
      ),
    ).rejects.toMatchObject(DENIED);
  });

  it("are capped per workspace per day, even if revoked, and the cap cannot be reset", async () => {
    const add = (from: number, to: number) =>
      as(f.adminB, f.b, (c) =>
        c.query(
          `insert into invitations (workspace_id, email, role, token_hash, expires_at, invited_by)
           select $1, 'p' || n || '@example.test', 'viewer', 'cap-' || n, now() + interval '1 day', $2
           from generate_series($3::int, $4::int) n`,
          [f.b, f.adminB, from, to],
        ),
      );
    await add(1, 49); // The fixture made the first.
    await as(f.adminB, f.b, (c) => c.query("delete from invitations"));
    await expect(add(50, 50)).rejects.toMatchObject({ constraint: "invitations_daily_limit" });
    await expect(as(f.adminB, f.b, (c) => c.query("update workspaces set invitation_count = 0"))).rejects.toMatchObject(DENIED);
    await owner.query("update workspaces set invitation_day = invitation_day - 1 where id = $1", [f.b]);
    await add(50, 50);
  });

  it("keeps token hashes unreadable by the app", async () => {
    await expect(as(f.adminB, f.b, (c) => c.query("select token_hash from invitations"))).rejects.toMatchObject(DENIED);
  });
});

describe("connection roles", () => {
  it("accepts the restricted roles and refuses the owner", async () => {
    await assertRestrictedRole(app, "plank_app");
    await assertRestrictedRole(auth, "plank_auth");
    await expect(assertRestrictedRole(owner, "plank_owner")).rejects.toThrow("Refusing to start");
    await expect(assertRestrictedRole(owner, "plank_app")).rejects.toThrow("Refusing to start");
  });

  it("keeps identity secrets away from the app role", async () => {
    for (const table of ["sessions", "accounts", "passkeys", "verifications", "rate_limits", "instance_operators"]) {
      await expect(app.query(`select 1 from ${table}`)).rejects.toMatchObject(DENIED);
    }
    await expect(app.query("select app.registration_allowed('guest@example.test')")).rejects.toMatchObject(DENIED);
  });

  it("keeps tenant data away from the auth role", async () => {
    for (const table of ["workspaces", "memberships", "invitations", "instance_operators"]) {
      await expect(auth.query(`select 1 from ${table}`)).rejects.toMatchObject(DENIED);
    }
  });
});

// Protects future slices: a new tenant table without RLS fails here.
describe("catalog guard", () => {
  let tenantTables: string[];
  beforeAll(async () => {
    const { rows } = await owner.query<{ name: string }>(
      `select c.relname as name from pg_class c
       where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and (c.relname = 'workspaces' or exists (
         select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'workspace_id' and not a.attisdropped))
       order by 1`,
    );
    tenantTables = rows.map((r) => r.name);
  });

  it("finds RLS and a plank_app policy on every tenant table", async () => {
    expect(tenantTables).toEqual(expect.arrayContaining(["invitations", "memberships", "workspaces"]));
    const { rows } = await owner.query<{ name: string }>(
      `select c.relname as name from pg_class c
       where c.relnamespace = 'public'::regnamespace and c.relname = any($1)
         and (not c.relrowsecurity or not exists (
           select 1 from pg_policy p where p.polrelid = c.oid and 'plank_app'::regrole = any(p.polroles)))`,
      [tenantTables],
    );
    expect(rows).toEqual([]);
  });

  it("finds no table outside the known global list without a workspace_id", async () => {
    const { rows } = await owner.query<{ name: string }>(
      `select relname as name from pg_class
       where relnamespace = 'public'::regnamespace and relkind in ('r', 'p', 'v', 'm') and relname <> all($1) order by 1`,
      [tenantTables],
    );
    expect(rows.map((r) => r.name)).toEqual([
      "accounts",
      "ai_settings",
      "instance_operators",
      "jwks",
      "oauth_access_tokens",
      "oauth_client_assertions",
      "oauth_client_resources",
      "oauth_clients",
      "oauth_consents",
      "oauth_refresh_tokens",
      "oauth_resources",
      "operator_events",
      "passkeys",
      "rate_limits",
      "sessions",
      "users",
      "verifications",
    ]);
  });

  it("finds workspace_id in every foreign key between tenant tables, pointing at workspace_id", async () => {
    const { rows } = await owner.query(
      `select con.conname from pg_constraint con
       join pg_class src on src.oid = con.conrelid join pg_class dst on dst.oid = con.confrelid
       where con.contype = 'f' and src.relname = any($1) and dst.relname = any($1) and dst.relname <> 'workspaces'
         and not exists (
           select 1 from unnest(con.conkey, con.confkey) k(s, d)
           join pg_attribute sa on sa.attrelid = src.oid and sa.attnum = k.s and sa.attname = 'workspace_id'
           join pg_attribute da on da.attrelid = dst.oid and da.attnum = k.d and da.attname = 'workspace_id')`,
      [tenantTables],
    );
    expect(rows).toEqual([]);
  });

  it("finds workspace_id in every unique index, so errors cannot reveal another workspace's rows", async () => {
    const { rows } = await owner.query<{ name: string }>(
      `select i.indexrelid::regclass::text as name from pg_index i join pg_class c on c.oid = i.indrelid
       where i.indisunique and c.relname = any($1) and c.relname <> 'workspaces'
         and (select array_agg(a.attname::text) from pg_attribute a where a.attrelid = c.oid and a.attnum = any(i.indkey)) <> '{id}'
         and not exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attnum = any(i.indkey) and a.attname = 'workspace_id')`,
      [tenantTables],
    );
    // Random 256-bit hashes, which cannot be guessed.
    expect(rows.map((r) => r.name)).toEqual(["invitations_token_hash_unique"]);
  });

  it("finds a fixed search_path on every SECURITY DEFINER function, and none open to PUBLIC", async () => {
    const { rows } = await owner.query(
      `select p.proname from pg_proc p where p.pronamespace in ('app'::regnamespace, 'public'::regnamespace)
         and ((p.prosecdef and not coalesce(p.proconfig::text like '%search_path=%', false))
           or p.proacl is null or exists (select 1 from aclexplode(p.proacl) x where x.grantee = 0))`,
    );
    expect(rows).toEqual([]);
  });
});

it("uses drizzle's parameterisation for context values", async () => {
  // Reaches Postgres as a value: an invalid uuid (22P02), not broken SQL (42601).
  const hostile = `${randomUUID()}' || '`;
  await expect(tenant.withUser(hostile, (db) => db.execute(sql`select app.user_id()`))).rejects.toMatchObject({
    code: "22P02",
  });
});

it("keeps row values out of thrown errors", async () => {
  const error: unknown = await tenant
    .withWorkspace(f.adminB, "bravo", ({ db, workspace: ws }) =>
      db.insert(invitations).values({
        workspaceId: ws.id,
        email: "guest@example.test",
        role: "viewer",
        tokenHash: "another-hash",
        expiresAt: new Date(),
        invitedBy: f.adminB,
      }),
    )
    .catch((e: unknown) => e);
  expect(error).toMatchObject({ code: "23505", constraint: "invitations_one_pending_idx" });
  expect(JSON.stringify(error, Object.getOwnPropertyNames(error))).not.toMatch(/guest@example|another-hash/);
});

describe("instance access administration", () => {
  async function session(user: string, verified = true, minutes = 0) {
    const id = randomUUID();
    await owner.query(`insert into sessions(id, user_id, token, expires_at, passkey_verified, created_at)
      values ($1, $2, $3, now() + interval '1 day', $4, now() - $5 * interval '1 minute')`,
      [id, user, randomUUID(), verified, minutes]);
    return id;
  }

  const change = (actor: string, sid: string, target: string, action: string) =>
    as(actor, null, async c => (await c.query("select app.manage_person($1,$2,$3) as ok", [sid, target, action])).rows[0].ok);

  it("requires a fresh passkey session belonging to the operator, even for reads", async () => {
    await owner.query("insert into instance_operators(user_id) values ($1)", [f.adminA]);
    const other = await session(f.adminB);
    for (const [actor, sid] of [
      [f.adminA, await session(f.adminA, false)], [f.adminA, await session(f.adminA, true, 11)],
      [f.adminA, other], [f.adminB, other],
    ] as const) {
      await as(actor, null, async c => {
        expect(await count(c, "select * from app.operator_people($1,'')", [sid])).toBe(0);
        expect(await count(c, "select * from app.operator_history($1)", [sid])).toBe(0);
        expect(await count(c, "select * from app.operator_workspaces($1,'')", [sid])).toBe(0);
        expect((await c.query("select app.edit_workspace($1,$2,'bravo','harbor','new','kelp') as ok", [sid, f.b])).rows[0].ok).toBe(false);
      });
      expect(await change(actor, sid, f.viewerA, "grant")).toBe(false);
    }
    await expect(app.query("select * from operator_events")).rejects.toMatchObject(DENIED);
  });

  it("ends sessions, records changes and preserves at least one operator", async () => {
    await owner.query("insert into instance_operators(user_id) values ($1)", [f.adminA]);
    const sid = await session(f.adminA);
    expect(await change(f.adminA, sid, f.adminA, "revoke")).toBe(false);
    for (const action of ["grant", "signout", "revoke"]) {
      await session(f.adminB);
      expect(await change(f.adminA, sid, f.adminB, action)).toBe(true);
      expect((await owner.query("select id from sessions where user_id=$1", [f.adminB])).rowCount).toBe(0);
    }
    const events = await owner.query("select action from operator_events where actor_id=$1 order by created_at", [f.adminA]);
    expect(events.rows.map(r => r.action)).toEqual(["grant", "signout", "revoke"]);
  });

  it("allows audited workspace edits without granting membership or overwriting concurrent changes", async () => {
    await owner.query("insert into instance_operators(user_id) values ($1)", [f.adminA]);
    const sid = await session(f.adminA);
    await as(f.adminA, null, async c => {
      const spaces = await c.query("select * from app.operator_workspaces($1,'BRAVO')", [sid]);
      expect(spaces.rows).toEqual([{ id: f.b, name: "bravo", slug: "bravo", accent: "harbor", members: "2", admins: "1" }]);
      const update = () => c.query("select app.edit_workspace($1,$2,'bravo','harbor','new','kelp') as ok", [sid, f.b]);
      expect((await update()).rows[0].ok).toBe(true);
      expect((await update()).rows[0].ok).toBe(false);
      expect(await count(c, "select id from workspaces where id = $1", [f.b])).toBe(0);
      expect(await count(c, "select * from app.operator_history($1) where target='bravo' and action='workspace'", [sid])).toBe(1);
    });
  });

  it("limits setup checks per operator and service", async () => {
    await owner.query("insert into instance_operators(user_id) values ($1)", [f.adminA]);
    const start = (actor: string, kind: string) =>
      as(actor, null, async c => (await c.query("select app.start_operator_check($1) as ok", [kind])).rows[0].ok);
    expect(await start(f.adminB, "mail")).toBe(false);
    expect(await start(f.adminA, "mail")).toBe(true);
    expect(await start(f.adminA, "mail")).toBe(false);
    expect(await start(f.adminA, "storage")).toBe(true);
    expect(await start(f.adminA, "other")).toBe(false);
  });

  it("serializes simultaneous revocations", async () => {
    await owner.query("insert into instance_operators(user_id) values ($1), ($2)", [f.adminA, f.adminB]);
    const a = await session(f.adminA);
    const b = await session(f.adminB);
    const results = await Promise.all([change(f.adminA, a, f.adminB, "revoke"), change(f.adminB, b, f.adminA, "revoke")]);
    expect(results.sort()).toEqual([false, true]);
  });
});
