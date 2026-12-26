/** Returns `path` only if it stays on this site; otherwise "/". Prevents open redirects. */
export function safePath(path: string | null | undefined): string {
  if (!path?.startsWith("/")) return "/";
  try {
    const base = "http://plank.invalid";
    const url = new URL(path, base);
    // URL parsing normalises tricks such as "//host", "/\host" and embedded tabs.
    return url.origin === base && !url.pathname.startsWith("//") ? url.pathname + url.search : "/";
  } catch {
    return "/";
  }
}
