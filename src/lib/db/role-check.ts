import type { Pool } from "pg";

/** Throws unless the pool's role is the expected one and is actually subject to RLS. */
export async function assertRestrictedRole(pool: Pool, expectedRole: string): Promise<void> {
  const { rows } = await pool.query<{ role: string; unrestricted: boolean; owns_tables: boolean }>(`
    select current_user as role,
      (select bool_or(r.rolsuper or r.rolbypassrls) from pg_roles r
        where pg_has_role(current_user, r.oid, 'member')) as unrestricted,
      exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname in ('public', 'app') and pg_has_role(current_user, c.relowner, 'member')) as owns_tables
  `);
  const row = rows[0];
  if (!row || row.role !== expectedRole || row.unrestricted || row.owns_tables) {
    throw new Error(
      `Refusing to start: the database connection must use the restricted role ${expectedRole}, ` +
        `which must not own tables, be a superuser or bypass row-level security. Connected as "${row?.role}".`,
    );
  }
}
