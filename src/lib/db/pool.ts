import "server-only";
import { Pool } from "pg";
import { env } from "../env";
import { assertRestrictedRole } from "./role-check";

function createPool(connectionString: string): Pool {
  const pool = new Pool({ connectionString, max: 5, idleTimeoutMillis: 10_000 });
  // Without a listener, a dropped idle connection would crash the process.
  pool.on("error", (error) => console.error("Idle database connection failed:", error.message));
  return pool;
}

interface Pools {
  app: Pool;
  auth: Pool;
  worker: Pool;
  checked?: Promise<void>;
}
// Survives dev-server reloads, which would otherwise leak pools.
const store = globalThis as typeof globalThis & { plankPools?: Pools };

function pools(): Pools {
  return (store.plankPools ??= {
    app: createPool(env().DATABASE_URL),
    auth: createPool(env().AUTH_DATABASE_URL),
    worker: createPool(env().WORKER_DATABASE_URL),
  });
}

export const appPool = (): Pool => pools().app;
export const authPool = (): Pool => pools().auth;
export const workerPool = (): Pool => pools().worker;

/** Resolves once every connection is proven to be subject to RLS. Failures are retried. */
export function databaseReady(): Promise<void> {
  const current = pools();
  current.checked ??= Promise.all([
    assertRestrictedRole(current.app, "plank_app"),
    assertRestrictedRole(current.auth, "plank_auth"),
    assertRestrictedRole(current.worker, "plank_worker"),
  ]).then(
    () => undefined,
    (error: unknown) => {
      current.checked = undefined;
      throw error;
    },
  );
  return current.checked;
}
