import "server-only";
import { createTenantDb, type TenantDb } from "./context";
import { appPool, databaseReady } from "./pool";

export {
  AssistantRefusedError,
  WorkspaceNotFoundError,
  type TenantDb,
  type Tx,
  type Workspace,
  type WorkspaceContext,
} from "./context";

let tenantDb: TenantDb | undefined;
async function ready(): Promise<TenantDb> {
  await databaseReady();
  return (tenantDb ??= createTenantDb(appPool()));
}

export const withUser: TenantDb["withUser"] = async (userId, fn) => (await ready()).withUser(userId, fn);
export const withWorkspace: TenantDb["withWorkspace"] = async (userId, slug, fn) =>
  (await ready()).withWorkspace(userId, slug, fn);
export const withAssistant: TenantDb["withAssistant"] = async (assistant, slug, creating, fn) =>
  (await ready()).withAssistant(assistant, slug, creating, fn);
