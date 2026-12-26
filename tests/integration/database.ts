import { Pool } from "pg";

const base = process.env.TEST_DATABASE_SERVER ?? "localhost:54329";
export const TEST_DATABASE = "plank_test";
export const urls = {
  admin: `postgres://plank_owner:plank_owner@${base}/plank`,
  owner: `postgres://plank_owner:plank_owner@${base}/${TEST_DATABASE}`,
  app: `postgres://plank_app:plank_app@${base}/${TEST_DATABASE}`,
  auth: `postgres://plank_auth:plank_auth@${base}/${TEST_DATABASE}`,
  worker: `postgres://plank_worker:plank_worker@${base}/${TEST_DATABASE}`,
};
export const createPool = (role: "owner" | "app" | "auth" | "worker", max = 5) => new Pool({ connectionString: urls[role], max });
