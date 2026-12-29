"use client";

import { MediaButton } from "./media-viewer";
import { mediaType } from "@/lib/media";
import { DownloadIcon, PaperclipIcon } from "lucide-react";
import { useRef, useState } from "react";
import { deleteAttachmentAction, finishUploadAction, startUploadAction } from "@/app/w/[slug]/b/upload-actions";
import { Button } from "@/components/ui/button";
import { useMutation } from "@/hooks/use-mutation";
import type { Attachment } from "@/services/attachments";
import { ErrorBanner, LocalTime } from "./task-bits";

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${Number((bytes / 1024 / 1024).toFixed(1))} MB`;
}

/** Sends the file straight to storage. fetch cannot report upload progress, so this uses XHR. */
export function send(url: string, file: File, onProgress: (percent: number) => void): Promise<boolean> {
  return new Promise((resolve) => {
    const request = new XMLHttpRequest();
    request.open("PUT", url);
    request.setRequestHeader("Content-Type", "application/octet-stream");
    request.setRequestHeader("If-None-Match", "*");
    request.upload.onprogress = ({ loaded, total }) => onProgress(Math.round((loaded / total) * 100));
    request.onload = () => resolve(request.status >= 200 && request.status < 300);
    request.onerror = () => resolve(false);
    request.onabort = () => resolve(false);
    // The original type would not match what the server signed.
    request.send(new Blob([file], { type: "application/octet-stream" }));
  });
}

interface Props {
  slug: string;
  taskId: string;
  files: Attachment[];
  userId: string;
  canEdit: boolean;
  isAdmin: boolean;
  /** Bytes, or null when this Plank has no file storage. */
  limit: number | null;
  onBusy: (busy: boolean) => void;
}

export function Attachments({ slug, taskId, files, userId, canEdit, isAdmin, limit, onBusy }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<{ name: string; percent: number } | null>(null);
  const [failures, setFailures] = useState<string[]>([]);
  if (limit === null || (!canEdit && files.length === 0)) return null;

  async function upload(file: File): Promise<string | undefined> {
    setProgress({ name: file.name, percent: 0 });
    if (file.size > limit!) return `Files can be up to ${formatSize(limit!)}.`;
    const { error, upload } = await startUploadAction(slug, { taskId, name: file.name, size: file.size });
    if (!upload) return error ?? "The upload could not start.";
    if (await send(upload.url, file, (percent) => setProgress({ name: file.name, percent }))) {
      return (await finishUploadAction(slug, { attachmentId: upload.id })).error;
    }
    await deleteAttachmentAction(slug, { attachmentId: upload.id });
    return "The upload was interrupted. Check your connection and attach it again.";
  }

  async function uploadAll(chosen: File[]) {
    setFailures([]);
    onBusy(true);
    for (const file of chosen) {
      const problem = await upload(file).catch(() => "Plank could not be reached. Attach it again.");
      if (problem) setFailures((all) => [...all, `${file.name}: ${problem}`]);
    }
    setProgress(null);
    onBusy(false);
  }

  return (
    <section
      className="grid gap-2"
      aria-label="Attachments"
      onDragOver={(event) => {
        if (canEdit && event.dataTransfer.types.includes("Files")) event.preventDefault();
      }}
      onDrop={(event) => {
        if (!canEdit || !event.dataTransfer.files.length) return;
        event.preventDefault();
        if (!progress) void uploadAll([...event.dataTransfer.files]);
      }}
    >
      <div className="flex items-center justify-between">
        <h2>Attachments</h2>
        {canEdit && (
          <>
            <input
              ref={input}
              type="file"
              multiple
              hidden
              aria-label="Files to attach"
              onChange={(event) => {
                const chosen = [...(event.target.files ?? [])];
                event.target.value = "";
                if (chosen.length) void uploadAll(chosen);
              }}
            />
            <Button variant="ghost" size="sm" disabled={progress !== null} onClick={() => input.current?.click()}>
              <PaperclipIcon /> Attach files
            </Button>
          </>
        )}
      </div>
      {files.length > 0 && (
        <ul className="divide-y divide-border/60 rounded-xl border bg-card">
          {files.map((file) => (
            <FileRow key={file.id} slug={slug} file={file} canDelete={isAdmin || (canEdit && file.uploadedBy === userId)} />
          ))}
        </ul>
      )}
      <div role="status">
        {progress && (
          <p className="text-muted-foreground">
            <span className="wrap-anywhere">Uploading {progress.name}</span> {progress.percent}%
          </p>
        )}
      </div>
      {failures.map((message, index) => (
        <ErrorBanner
          key={message}
          message={message}
          onDismiss={() => setFailures((all) => all.filter((_, i) => i !== index))}
        />
      ))}
    </section>
  );
}

function FileRow({ slug, file, canDelete }: { slug: string; file: Attachment; canDelete: boolean }) {
  const [confirming, setConfirming] = useState(false);
  const { mutate, pending, error, dismiss } = useMutation();
  return (
    <li className="grid gap-1 px-3 py-2.5">
      <div className="flex items-center gap-2">
        {mediaType(file.name) ? <MediaButton id={file.id} name={file.name} /> : (
          <a
            href={`/w/${slug}/files/${file.id}`}
            download
            className="flex min-w-0 items-center gap-2 font-medium underline-offset-4 hover:underline"
          >
            <DownloadIcon aria-hidden className="size-4 shrink-0 text-primary-text" />
            <span className="truncate">{file.name}</span>
          </a>
        )}
        <span className="shrink-0 rounded-full bg-foreground/[0.06] px-2 py-0.5 text-[11px] text-muted-foreground tabular-nums">
          {formatSize(file.size)}
        </span>
        {canDelete && !confirming && (
          <Button
            variant="ghost"
            size="xs"
            className="ml-auto"
            aria-label={`Delete ${file.name}`}
            onClick={() => setConfirming(true)}
          >
            Delete
          </Button>
        )}
      </div>
      <p className="pl-6 text-xs text-muted-foreground">
        {file.uploader}, <LocalTime date={file.createdAt} />
      </p>
      {confirming && (
        <div className="flex items-center gap-2 pl-6">
          <span>Delete this file for good?</span>
          <Button
            variant="destructive"
            size="xs"
            disabled={pending}
            onClick={() => mutate(() => deleteAttachmentAction(slug, { attachmentId: file.id }))}
          >
            Delete file
          </Button>
          <Button variant="ghost" size="xs" onClick={() => setConfirming(false)}>
            Keep
          </Button>
        </div>
      )}
      <ErrorBanner message={error} onDismiss={dismiss} />
    </li>
  );
}
