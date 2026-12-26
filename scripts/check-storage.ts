import { randomUUID } from "node:crypto";
import { env } from "../src/lib/env";
import { deleteObject, downloadUrl, storedSize, uploadUrl } from "../src/lib/storage";

/** Tries everything Plank needs from the bucket, with one tiny file that it deletes again. */
async function main(): Promise<void> {
  const key = `check/${randomUUID()}`;
  const body = "plank";
  const headers = { "content-type": "application/octet-stream", "if-none-match": "*" };
  const url = await uploadUrl(key, body.length);
  const put = async (content: string) => (await fetch(url, { method: "PUT", headers, body: content })).status;
  let failed = false;
  const check = (what: string, passed: boolean, found: unknown) => {
    console.log(`${passed ? "ok  " : "FAIL"} ${what}${passed ? "" : ` (got ${String(found)})`}`);
    failed ||= !passed;
  };

  const preflight = await fetch(url, {
    method: "OPTIONS",
    headers: {
      origin: env().APP_URL,
      "access-control-request-method": "PUT",
      "access-control-request-headers": "content-type,if-none-match",
    },
  });
  const allowed = preflight.headers.get("access-control-allow-origin");
  check("browsers on APP_URL may upload", preflight.ok && (allowed === env().APP_URL || allowed === "*"), `${preflight.status}, ${allowed}`);
  try {
    const wrongSize = await put(`${body}, but longer`);
    check("a file of the wrong size is refused", wrongSize >= 400, wrongSize);
    const first = await put(body);
    check("a file can be uploaded", first === 200, first);
    const second = await put("other");
    check("an uploaded file cannot be replaced", second === 412, second);
    const size = await storedSize(key);
    check("its size can be read", size === body.length, size);
    const download = await fetch(await downloadUrl(key, "check.txt"));
    const text = await download.text();
    check("it downloads unchanged, as an attachment", text === body && /^attachment/.test(download.headers.get("content-disposition") ?? ""), download.status);
    const open = await fetch(url.split("?")[0]!);
    check("it cannot be read without a signed address", open.status >= 400, open.status);
  } finally {
    await deleteObject(key);
  }
  const left = await storedSize(key);
  check("it can be deleted", left === null, left);
  if (failed) process.exit(1);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
