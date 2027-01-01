import { expect, it } from "vitest";
import { STARTERS } from "@/lib/page-starters";
import { depthOf, heightOf, outline, subtreeOf } from "@/lib/page-tree";
import { survives } from "@/lib/rich-text";

const page = (id: string, parentId: string | null = null) => ({ id, parentId, title: id, kind: "doc" as const, shared: false });
const pages = [page("a"), page("b", "a"), page("c", "b"), page("d")];

it("measures and walks the tree", () => {
  expect(depthOf(pages, "a")).toBe(1);
  expect(depthOf(pages, "c")).toBe(3);
  expect(heightOf(pages, "a")).toBe(3);
  expect(heightOf(pages, "b")).toBe(2);
  expect(heightOf(pages, "d")).toBe(1);
  expect(subtreeOf(pages, "b")).toEqual(["b", "c"]);
  expect(outline(pages).map(({ id, depth }) => `${id}${depth}`)).toEqual(["a1", "b2", "c3", "d1"]);
});

it("does not hang on damaged data", () => {
  const loop = [page("a", "b"), page("b", "a")];
  expect(depthOf(loop, "a")).toBeGreaterThan(1);
  expect(subtreeOf(loop, "a")).toEqual(["a", "b"]);
});

it("offers starters the rich editor can hold", () => {
  for (const { body } of STARTERS) expect(survives(body)).toBe(true);
});
