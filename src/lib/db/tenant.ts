import "server-only";
import { createTenantDb, type TenantDb } from "./context";
import { appPool, databaseReady } from "./pool";

export { WorkspaceNotFoundError, type Tx, type Workspace, type WorkspaceContext } from "./context";

let tenantDb: TenantDb | undefined;
async function ready(): Promise<TenantDb> {
  await databaseReady();
  return (tenantDb ??= createTenantDb(appPool()));
}

export const withUser: TenantDb["withUser"] = async (userId, fn) => (await ready()).withUser(userId, fn);
export const withWorkspace: TenantDb["withWorkspace"] = async (userId, slug, fn) =>
  (await ready()).withWorkspace(userId, slug, fn);
