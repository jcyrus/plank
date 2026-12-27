import { headers } from "next/headers";
import type { ReactNode } from "react";
import { loadBoard } from "@/lib/board-page";

interface Props {
  children: ReactNode;
  params: Promise<{ slug: string; key: string }>;
}

/**
 * Decides what the skeleton in loading.tsx waits for. Moving within the app, it shows at once. On a
 * full page load the board is awaited here, above the skeleton, so both arrive together: the board
 * answers clicks sooner, and a missing one still gets a real 404.
 */
export default async function BoardGroup({ children, params }: Props) {
  const withinApp = (await headers()).get("sec-fetch-dest") === "empty";
  if (!withinApp) {
    const { slug, key } = await params;
    await loadBoard(slug, key);
  }
  return children;
}
