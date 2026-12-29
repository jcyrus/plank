import "server-only";
import { AwsV4Signer } from "aws4fetch";
import { env } from "./env";

const UPLOAD_SECONDS = 600;
const DOWNLOAD_SECONDS = 60;

export const storageEnabled = (): boolean => Boolean(env().S3_ENDPOINT);
/** Bytes, or null when attachments are turned off. */
export const uploadLimit = (): number | null => (storageEnabled() ? env().MAX_UPLOAD_MB * 1024 * 1024 : null);

type Method = "PUT" | "GET" | "HEAD" | "DELETE";

/** Signs everything into the URL, so it works from a browser. Headers given here must be sent exactly. */
async function signedUrl(
  method: Method,
  key: string,
  seconds: number,
  { headers, query }: { headers?: Record<string, string>; query?: Record<string, string> } = {},
): Promise<string> {
  const { S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY, S3_REGION } = env();
  if (!S3_ENDPOINT || !S3_BUCKET || !S3_ACCESS_KEY_ID || !S3_SECRET_ACCESS_KEY) {
    throw new Error("File storage is not configured");
  }
  const url = new URL(`${S3_ENDPOINT.replace(/\/+$/, "")}/${S3_BUCKET}/${key}`);
  url.searchParams.set("X-Amz-Expires", String(seconds));
  for (const [name, value] of Object.entries(query ?? {})) url.searchParams.set(name, value);
  const signed = await new AwsV4Signer({
    method,
    url: url.href,
    headers,
    accessKeyId: S3_ACCESS_KEY_ID,
    secretAccessKey: S3_SECRET_ACCESS_KEY,
    service: "s3",
    region: S3_REGION,
    signQuery: true,
    allHeaders: true,
  }).sign();
  return signed.url.href;
}

/**
 * Accepts one file of exactly `size` bytes. The type is always generic: what a browser claims about a
 * file is not worth trusting, and downloads never use it.
 */
export const uploadUrl = (key: string, size: number): Promise<string> =>
  signedUrl("PUT", key, UPLOAD_SECONDS, {
    // The last one refuses a second upload, which would replace a file already checked.
    headers: { "content-length": String(size), "content-type": "application/octet-stream", "if-none-match": "*" },
  });

/** Always saves to disk under the original name. An uploaded page never opens in a tab. */
export function downloadUrl(key: string, name: string): Promise<string> {
  const ascii = name.replace(/[^\x20-\x7e]|["\\%]/g, "_");
  const encoded = encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return signedUrl("GET", key, DOWNLOAD_SECONDS, {
    query: {
      "response-content-disposition": `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`,
      "response-content-type": "application/octet-stream",
    },
  });
}

async function request(method: "HEAD" | "DELETE", key: string): Promise<Response> {
  const response = await fetch(await signedUrl(method, key, 60), {
    method,
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  // Without the URL, which is signed.
  if (!response.ok && response.status !== 404) throw new Error(`File storage answered ${response.status} to ${method}`);
  return response;
}

/** The stored object's size, or null if it is not there. */
export async function storedSize(key: string): Promise<number | null> {
  const response = await request("HEAD", key);
  return response.ok ? Number(response.headers.get("content-length")) : null;
}

/** Succeeds if the object is already gone. */
export async function deleteObject(key: string): Promise<void> {
  await request("DELETE", key);
}

/** Probe only the header. Never trust the browser's declared type. */
export async function mediaHeader(key: string) {
  const response = await fetch(await signedUrl("GET", key, 60), {
    headers: { Range: "bytes=0-511" }, cache: "no-store", signal: AbortSignal.timeout(10000),
  });
  if (response.status !== 206 || Number(response.headers.get("content-length")) > 512) {
    await response.body?.cancel();
    return new Uint8Array();
  }
  return new Uint8Array(await response.arrayBuffer());
}

export async function streamMedia(key: string, type: string, request: Request) {
  const range = request.headers.get("range");
  const response = await fetch(await signedUrl("GET", key, 60), {
    headers: range ? { Range: range } : {}, cache: "no-store", signal: request.signal,
  });
  const headers = new Headers({
    "Content-Type": type, "Content-Disposition": "inline", "X-Content-Type-Options": "nosniff",
    "Cache-Control": "private, no-store", "Content-Security-Policy": "default-src 'none'; sandbox",
    "Cross-Origin-Resource-Policy": "same-origin", "Accept-Ranges": "bytes",
  });
  for (const name of ["content-length", "content-range"]) {
    const value = response.headers.get(name);
    if (value) headers.set(name, value);
  }
  if (!response.ok) {
    await response.body?.cancel();
    headers.delete("content-length");
    return new Response(null, { status: response.status === 416 ? 416 : 404, headers });
  }
  return new Response(response.body, { status: response.status, headers });
}
