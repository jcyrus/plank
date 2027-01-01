import { type NextRequest, NextResponse } from "next/server";
import { PATH_HEADER } from "@/lib/path-header";

/**
 * Tells pages their own address, which they cannot otherwise see, so that signing in can lead back to it.
 * Access is checked where data is read, never here.
 */
export function proxy(request: NextRequest): NextResponse {
  const headers = new Headers(request.headers);
  // Always set, so a value sent from outside is never used.
  headers.set(PATH_HEADER, request.nextUrl.pathname + request.nextUrl.search);
  return NextResponse.next({ request: { headers } });
}

export const config = { matcher: ["/w/:path*", "/operator/:path*", "/connect"] };
