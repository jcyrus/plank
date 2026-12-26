import { createHash, timingSafeEqual } from "node:crypto";
import { env } from "@/lib/env";
import { runMaintenance } from "@/lib/maintenance";

export const maxDuration = 120;

const digest = (value: string): Buffer => createHash("sha256").update(value).digest();

/** Call daily with `Authorization: Bearer $CRON_SECRET`. Safe to repeat or overlap. */
export async function POST(request: Request): Promise<Response> {
  const secret = env().CRON_SECRET;
  if (!secret || !timingSafeEqual(digest(request.headers.get("authorization") ?? ""), digest(`Bearer ${secret}`))) {
    return new Response(null, { status: 401 });
  }
  try {
    return Response.json(await runMaintenance());
  } catch (error) {
    console.error("Maintenance failed:", error instanceof Error ? error.message : "unknown error");
    return Response.json({ error: "Maintenance failed" }, { status: 500 });
  }
}
