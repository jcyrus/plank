import { useEffect, useRef, useState } from "react";
import { startUploadAction, discardImageAction } from "@/app/w/[slug]/b/upload-actions";
import { imageName, imagePath, mediaType } from "@/lib/media";
import type { Attachment } from "@/services/attachments";
import { send } from "./attachments";

interface Draft {
  id: string;
  file: File;
  name: string;
  url: string;
  progress: number;
  error?: string;
  uploaded?: string;
}

export function useDescriptionImages(slug: string, taskId: string, files: Attachment[], limit: number | null) {
  const drafts = useRef(new Map<string, Draft>());
  const [status, update] = useState<Draft[]>([]);
  const [error, warn] = useState("");
  function refresh() {
    update([...drafts.current.values()]);
  }
  // Daily maintenance also removes abandoned uploads when the browser goes offline.
  function discard(id: string) {
    void discardImageAction(slug, { taskId, id }).catch(() => undefined);
  }

  function clear(saved: string[] = []) {
    for (const draft of drafts.current.values()) {
      URL.revokeObjectURL(draft.url);
      if (draft.uploaded && !saved.includes(draft.uploaded)) discard(draft.uploaded);
    }
    drafts.current.clear();
    refresh();
    warn("");
  }
  useEffect(() => {
    const active = drafts.current;
    return () => {
      for (const draft of active.values()) URL.revokeObjectURL(draft.url);
      active.clear();
    };
  }, []);

  async function upload(draft: Draft) {
    draft.error = undefined;
    draft.progress = 0;
    refresh();
    try {
      const result = await startUploadAction(slug, { taskId, name: draft.name, size: draft.file.size });
      if (!result.upload) {
        draft.error = result.error ?? "Upload failed.";
        return;
      }
      const { id, url } = result.upload;
      const sent = drafts.current.has(draft.id) && await send(url, draft.file, (percent) => {
        draft.progress = percent;
        refresh();
      });
      if (!sent || !drafts.current.has(draft.id)) {
        discard(id);
        draft.error = "Upload interrupted.";
        return;
      }
      draft.uploaded = id;
      warn("");
    } catch {
      draft.error = "Upload interrupted.";
    } finally {
      refresh();
    }
  }

  function paste(data: DataTransfer | null) {
    const images = Array.from(data?.files ?? []).filter((file) => file.type.startsWith("image/"));
    if (!images.length) return null;
    warn("");
    const inserted: string[] = [];
    for (const file of images) {
      const name = imageName(file);
      if (!name) warn("Paste a PNG, JPEG, WebP, GIF or AVIF image.");
      else if (!limit) warn("File attachments are not set up on this Plank.");
      else if (file.size > limit) warn(`Images can be up to ${limit / 1024 / 1024} MB.`);
      else {
        const id = crypto.randomUUID();
        const draft = { id, file, name, url: URL.createObjectURL(file), progress: 0 };
        drafts.current.set(id, draft);
        inserted.push(id);
        void upload(draft);
      }
    }
    return inserted;
  }

  function source(id: string) {
    const local = drafts.current.get(id);
    if (local) return local.url;
    const file = files.find((item) => item.id === id);
    if (limit && file && mediaType(file.name)?.startsWith("image/")) return `/w/${slug}/files/${id}/preview`;
  }

  function prepare(text: string) {
    const images: string[] = [];
    for (const [id, draft] of drafts.current) {
      if (!text.includes(imagePath(id))) continue;
      if (!draft.uploaded) {
        warn(draft.error ? "Retry the upload or remove the image before saving." : "Wait for the image upload to finish.");
        return;
      }
      text = text.replaceAll(imagePath(id), imagePath(draft.uploaded));
      images.push(draft.uploaded);
    }
    return { description: text, images };
  }
  return { status, error, paste, source, prepare, clear, retry: upload };
}
