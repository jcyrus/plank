import type { Metadata } from "next";
import { People } from "./people";
export const metadata: Metadata = { title: "Members" };
export default async function MembersPage({ params }: PageProps<"/w/[slug]/members">) {
  return (
    <div className="grid gap-6">
      <h1>Members</h1>
      <People slug={(await params).slug} />
    </div>
  );
}
