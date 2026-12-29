"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import { PlayCircleIcon } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { mediaType } from "@/lib/media";
import type { Attachment } from "@/services/attachments";

const Media = createContext<{ slug: string; open: (id: string) => void } | null>(null);

export function MediaViewer({ slug, files, children }: { slug: string; files: Attachment[]; children: ReactNode }) {
  const [id, open] = useState("");
  const items = files.filter((file) => mediaType(file.name));
  const index = items.findIndex((file) => file.id === id);
  const file = items[index];
  function move(step: number) {
    open(items[(index + step + items.length) % items.length]!.id);
  }
  return (
    <Media.Provider value={{ slug, open }}>
      {children}
      <Dialog open={!!file} onOpenChange={(shown) => !shown && open("")}>
        {file && (
          <DialogContent className="max-h-[95dvh] grid-cols-1 overflow-auto sm:max-w-5xl" onKeyDown={(event) => {
            event.stopPropagation();
            if (event.target instanceof HTMLVideoElement) return;
            if (event.key === "ArrowLeft") move(-1);
            if (event.key === "ArrowRight") move(1);
          }}>
            <DialogTitle className="truncate pr-9">{file.name}</DialogTitle>
            <Preview key={file.id} file={file} path={`/w/${slug}/files/${file.id}`} />
            {items.length > 1 && (
              <div className="flex items-center justify-center gap-3">
                <Button variant="outline" onClick={() => move(-1)}>Previous</Button>
                <span aria-live="polite">{index + 1} / {items.length}</span>
                <Button variant="outline" onClick={() => move(1)}>Next</Button>
              </div>
            )}
          </DialogContent>
        )}
      </Dialog>
    </Media.Provider>
  );
}

function Preview({ file, path }: { file: Attachment; path: string }) {
  const [failed, fail] = useState(false);
  const [zoom, setZoom] = useState(false);
  const image = mediaType(file.name)?.startsWith("image/");
  return (
    <>
      <div className="max-h-[60dvh] min-w-0 overflow-auto rounded-lg bg-muted">
        {failed ? <p role="status" className="p-5">Preview unavailable. Download the file to open it.</p> : image ? (
          // eslint-disable-next-line @next/next/no-img-element -- private authenticated media
          <img alt={file.name} src={path + "/preview"} onError={() => fail(true)}
            className={zoom ? "w-[200%] max-w-none" : "mx-auto max-h-[60dvh] object-contain"} />
        ) : (
          <video controls playsInline aria-label={file.name} className="mx-auto max-h-[60dvh]" src={path + "/preview"} onError={() => fail(true)} />
        )}
      </div>
      <div className="flex items-center justify-center gap-4">
        {image && !failed && <Button variant="outline" onClick={() => setZoom(!zoom)}>{zoom ? "Fit image" : "Zoom in"}</Button>}
        <a className="underline" href={path} download>Download</a>
      </div>
    </>
  );
}

export function MediaButton({ id, name, inline = false }: { id: string; name: string; inline?: boolean }) {
  const media = useContext(Media);
  const [failed, fail] = useState(false);
  if (!media) return name;
  return (
    <button type="button" aria-label={`Preview ${name}`} className="inline-flex min-w-0 max-w-full cursor-zoom-in items-center gap-2 hover:underline"
      onClick={() => media.open(id)}>
      {failed ? <span>Preview unavailable</span> : inline || mediaType(name)?.startsWith("image/") ? (
        // eslint-disable-next-line @next/next/no-img-element -- private authenticated media
        <img loading="lazy" src={`/w/${media.slug}/files/${id}/preview`} alt={inline ? name : ""}
          className={inline ? "min-w-0 max-h-80 rounded-md object-contain" : "size-10 shrink-0 rounded-md object-cover"} onError={() => fail(true)} />
      ) : <PlayCircleIcon className="size-9 shrink-0 text-primary-text" />}
      {!inline && <span className="truncate">{name}</span>}
    </button>
  );
}
