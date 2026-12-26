import { Client } from "pg";
import { migrateDatabase } from "../../src/lib/db/migrate";
import { TEST_DATABASE, urls } from "./database";

export default async function setup(): Promise<void> {
  const client = new Client({ connectionString: urls.admin });
  await client.connect();
  try {
    await client.query(`drop database if exists ${TEST_DATABASE} with (force)`);
    await client.query(`create database ${TEST_DATABASE}`);
  } finally {
    await client.end();
  }
  await migrateDatabase(urls);
}
