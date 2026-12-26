import { open, rm } from "node:fs/promises";
import { parseArgs } from "node:util";

const USAGE = `Usage: PLANE_API_KEY=... pnpm plank:export-plane --project <address of the project in Plane> --out <file.json>

Create an API key in Plane under your profile settings. This only reads from Plane.`;

type Row = Record<string, unknown> & { id: string };
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { project: { type: "string" }, out: { type: "string" } } });
  const key = process.env.PLANE_API_KEY;
  const address = /^(https?:\/\/[^/]+)\/([^/]+)\/projects\/([0-9a-f-]{36})/.exec(values.project ?? "");
  if (!key || !address || !values.out) {
    console.error(USAGE);
    process.exit(1);
  }
  // Plane's hosted service answers API requests at a separate address.
  const origin = address[1] === "https://app.plane.so" ? "https://api.plane.so" : address[1];
  const base = `${origin}/api/v1/workspaces/${address[2]}/projects/${address[3]}/`;

  async function get(path: string): Promise<unknown> {
    for (let attempt = 1; ; attempt++) {
      const response = await fetch(base + path, {
        headers: { "X-API-Key": key!, Accept: "application/json" },
        // The key must not follow a redirect to another site.
        redirect: "error",
        signal: AbortSignal.timeout(30_000),
      });
      if (response.ok) return response.json();
      // Plane allows about 60 requests a minute.
      if ((response.status === 429 || response.status >= 500) && attempt < 8) await wait(15_000);
      else throw new Error(`Plane answered ${response.status} for ${path || "the project"}.`);
    }
  }
  async function list(path: string): Promise<Row[]> {
    const rows: Row[] = [];
    for (let cursor = ""; ; ) {
      const page = (await get(`${path}?per_page=100${cursor && `&cursor=${cursor}`}`)) as
        | Row[]
        | { results: Row[]; next_page_results: boolean; next_cursor: string };
      if (Array.isArray(page)) return page;
      rows.push(...page.results);
      if (!page.next_page_results) return rows;
      cursor = page.next_cursor;
    }
  }

  // Opened first, so a bad path fails now rather than after several minutes. Readable only by you.
  const out = values.out;
  const file = await open(out, "wx", 0o600);
  try {
    await file.writeFile(JSON.stringify(await collect()));
  } catch (error) {
    await rm(out);
    throw error;
  } finally {
    await file.close();
  }
  console.log(`Saved ${out}. It holds private project data, so delete it once imported.`);

  async function collect(): Promise<Record<string, unknown>> {
    const project = await get("");
    const states = await list("states/");
    const labels = await list("labels/");
    const members = await list("members/");
    const issues = await list("issues/");
    const comments: Record<string, Row[]> = {};
    const links: Record<string, Row[]> = {};
    console.log(`${issues.length} tasks. Reading comments and links takes about ${Math.ceil(issues.length / 28)} min.`);
    for (const [index, { id }] of issues.entries()) {
      for (const [name, into] of [["comments", comments], ["links", links]] as const) {
        const rows = await list(`issues/${id}/${name}/`);
        if (rows.length) into[id] = rows;
        await wait(1000);
      }
      if ((index + 1) % 25 === 0) console.log(`${index + 1} of ${issues.length}`);
    }
    return { project, states, labels, members, issues, comments, links };
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
