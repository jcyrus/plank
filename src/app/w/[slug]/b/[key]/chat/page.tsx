import type { Metadata } from "next";
import { ChatPage } from "@/components/chat/chat-page";
import { loadChatPage } from "@/lib/chat-page";

type Props = PageProps<"/w/[slug]/b/[key]/chat">;

export const metadata: Metadata = { title: "Chat" };

/** The open chat is in the query, so that a new one can get its address without the page starting over. */
export default async function BoardChatPage({ params, searchParams }: Props) {
  const { slug, key } = await params;
  const { c } = await searchParams;
  const chatId = typeof c === "string" ? c : null;
  const data = await loadChatPage(slug, key, chatId);
  return <ChatPage slug={slug} requested={chatId} stamp={crypto.randomUUID()} {...data} />;
}
