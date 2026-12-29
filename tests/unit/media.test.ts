import { expect, it } from "vitest";
import { matchesMedia, mediaType } from "@/lib/media";

it("rejects active documents even if renamed as media", () => {
  expect(mediaType("picture.svg")).toBeUndefined();
  expect(mediaType("picture.png.html")).toBeUndefined();
  for (const ext of ["PNG", "jpg", "webp", "gif", "avif", "mp4", "mov", "webm"]) {
    const type = mediaType("file." + ext);
    expect(type).toBeDefined();
    expect(matchesMedia(type!, Buffer.from("<html><script>"))).toBe(false);
  }
});

it("checks container signatures before preview", () => {
  expect(matchesMedia("video/mp4", Buffer.from("....ftypisom"))).toBe(true);
  expect(matchesMedia("video/mp4", Buffer.from("....ftypavif"))).toBe(false);
  expect(matchesMedia("image/webp", Buffer.from("RIFF....WEBP"))).toBe(true);
  expect(matchesMedia("image/webp", Buffer.from("RIFF....WAVE"))).toBe(false);
});
