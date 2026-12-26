/** Fails startup on bad configuration or a database role that could bypass RLS. */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { databaseReady } = await import("./lib/db/pool");
  await databaseReady();
}
