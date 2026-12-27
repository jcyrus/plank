import { type ReactNode, Suspense } from "react";
import { BoardScreen } from "@/components/board/board-screen";
import { requireUser } from "@/lib/auth/session";
import { loadBoard } from "@/lib/board-page";

interface Props {
  children: ReactNode;
  params: Promise<{ slug: string; key: string }>;
}

/** The board itself. It stays put while tasks open and close, and reloads after any change. */
export default async function BoardLayout({ children, params }: Props) {
  const { slug, key } = await params;
  const user = await requireUser();
  const data = await loadBoard(slug, key);
  return (
    <BoardScreen slug={slug} userId={user.id} {...data}>
      {/* The board does not wait for the task in the address. */}
      <Suspense>{children}</Suspense>
    </BoardScreen>
  );
}
