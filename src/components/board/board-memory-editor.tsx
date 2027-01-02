"use client";

import { ArrowDown, ArrowUp, Plus, Sparkles, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useTransition } from "react";
import { improveMemoryAction, saveBoardMemoryAction } from "@/app/w/[slug]/b/actions";
import ReplyMarkdown from "@/components/chat/reply-markdown";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { type BoardMemoryData, type ChatOffer, MAX_BOARD_MEMORY, MAX_MEMORY_ENTRY } from "@/lib/drafts";
import { onLeave } from "@/lib/leave";
import { insertNote, memorySections, topics, hasNote } from "@/lib/memory-sections";

type Props = {
  slug: string;
  boardId: string;
  initial: BoardMemoryData;
  offer: ChatOffer | null;
  compact?: boolean;
  onSaved?: (memory: BoardMemoryData) => void;
  onClose?: () => void;
};

type Form = { index: number; note: boolean; title: string; body: string };
const examples = [
  "What does the team build and for whom?",
  "Which tools and versions are required?",
  "What exceptions matter?",
  "When is work ready for review?",
  "How are releases verified?",
  "What must each task include?",
];
const count = (s: string) => s.length.toLocaleString("en-GB");

function Comparison({ before, after }: { before: string; after: string }) {
  return (
    <div className="grid gap-3 wrap-anywhere whitespace-pre-wrap md:grid-cols-2">
      {[before, after].map((text, i) => {
        const other = new Set((i ? before : after).split("\n"));
        return (
          <div key={i} className="min-w-0">
            <h3 className="mb-2 font-semibold">
              {i ? "After" : "Before"} · {count(text)}
            </h3>
            {text.split("\n").map((line, n) => (
              <div
                key={n}
                className={other.has(line) ? "text-muted-foreground" : i ? "bg-primary/10" : "bg-destructive/10"}
              >
                {line || " "}
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}

export function BoardMemoryEditor({ slug, boardId, initial, offer, compact, onSaved, onClose }: Props) {
  const router = useRouter();
  const [base, setBase] = useState(initial);
  const [text, setText] = useState(initial.content);
  const [mode, setMode] = useState<"Sections" | "Markdown" | "Preview">("Sections");
  const [form, setForm] = useState<Form | null>(null);
  const [undo, setUndo] = useState<string | null>(null);
  const [review, setReview] = useState<{ content: string; warnings: string[] } | null>(null);
  const [compare, setCompare] = useState(true);
  const [conflict, setConflict] = useState<BoardMemoryData | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, start] = useTransition();
  const dirty = text !== base.content;
  const editing = dirty || !!form || !!review;
  const sections = useMemo(() => memorySections(text), [text]);
  const over = text.length > MAX_BOARD_MEMORY;
  if (initial.version > base.version && !editing && !busy && !conflict) {
    setBase(initial);
    setText(initial.content);
    setNotice("");
    setUndo(null);
  }
  useEffect(() => {
    if (!editing) return;
    const leave = onLeave(() => confirm("Discard unsaved memory changes?"));
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      leave();
      window.removeEventListener("beforeunload", warn);
    };
  }, [editing]);
  function update(value: string) {
    setText(value);
    setNotice("");
    setError("");
  }
  const input = { boardId, content: text, expectedVersion: base.version };
  function save() {
    if (!dirty || busy || over || form || review || conflict) return;
    setError("");
    setNotice("");
    start(async () => {
      try {
        const res = await saveBoardMemoryAction(slug, input);
        if (res.conflict && res.memory) {
          setConflict(res.memory);
          setMode("Markdown");
          return;
        }
        if (!res.memory) {
          setError(res.error ?? "Could not save.");
          return;
        }
        setBase(res.memory);
        update(res.memory.content);
        setUndo(null);
        onSaved?.(res.memory);
        setNotice("Board memory saved.");
        router.refresh();
      } catch {
        setError("Could not reach Plank. Your draft is kept here.");
      }
    });
  }
  function improve() {
    if (
      !offer ||
      !confirm(
        "Send this draft to " +
          offer.service +
          " for a rewrite? This uses your AI allowance. Review the result before saving.",
      )
    )
      return;
    setError("");
    setNotice("");
    start(async () => {
      try {
        const res = await improveMemoryAction(slug, input);
        if (res.proposal) {
          setReview(res.proposal);
          setCompare(true);
        } else setError(res.error ?? "Could not improve memory.");
      } catch {
        setError("Could not reach Plank. Your draft is unchanged.");
      }
    });
  }
  function arrange(index: number, move: number) {
    const mixed = sections.some((p) => p.heading);
    const raw = sections.map((p) => {
      if (!move || p.heading) return p.raw;
      if (!p.label) return "## Notes\n\n" + p.raw;
      return mixed ? "## " + p.title + "\n\n" + p.body : p.raw;
    });
    const [item] = raw.splice(index, 1);
    if (move) raw.splice(index + move, 0, item!);
    else if (!confirm("Remove this section from the draft?")) return;
    setForm(null);
    update(
      raw
        .map((s, i) => (i < raw.length - 1 && !s.endsWith("\n\n") ? s + (s.endsWith("\n") ? "\n" : "\n\n") : s))
        .join(""),
    );
  }
  function apply() {
    if (!form) return;
    const { index, note } = form;
    const body = form.body.trim(),
      title = form.title.trim();
    const part = sections[index];
    if (note && hasNote(text, body)) {
      setError("This note already exists.");
      return;
    }
    if (note && part) update(insertNote(text, body, index));
    else {
      const value = note ? "- " + body : body;
      const raw =
        part?.label && title
          ? part.label + title + ":** " + value
          : title
            ? (part?.heading ?? "##") + " " + title + "\n\n" + value
            : value;
      if (!part) update([text.trimEnd(), raw].filter(Boolean).join("\n\n"));
      else
        update(sections.map((p, i) => (i === index ? raw + (i < sections.length - 1 ? "\n\n" : "") : p.raw)).join(""));
    }
    setForm(null);
    setMode("Sections");
  }
  function add(note: boolean) {
    setError("");
    setNotice("");
    setForm({ index: note && sections.length ? 0 : -1, note, title: "", body: "" });
  }
  const part = form ? sections[form.index] : null;
  const rawEditor = (
    <Textarea
      aria-label="Board memory"
      spellCheck={false}
      className="field-sizing-fixed h-full min-h-52 resize-none font-mono text-[13px]!"
      placeholder="Paste your project context here…"
      value={text}
      onChange={(e) => update(e.target.value)}
    />
  );
  return (
    <fieldset
      disabled={busy}
      className={
        "flex min-h-0 min-w-0 flex-col gap-3 text-[13px] " +
        (compact ? "flex-1 p-4" : "max-h-[max(24rem,calc(100dvh-16rem))]")
      }
      onKeyDown={(e) => {
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
          e.preventDefault();
          save();
        }
      }}
    >
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto font-semibold">
          {review ? "Review rewrite" : conflict ? "Resolve changes" : "Board memory"}
        </h2>
        {!review && !form && !conflict && (
          <Button size="sm" onClick={() => add(true)}>
            <Plus />
            Add note
          </Button>
        )}
      </div>
      {!review && !form && !conflict && (
        <>
          <p className="text-muted-foreground">
            AI receives all saved memory on every turn. Share lasting facts and exceptions. Keep secrets and temporary
            updates out.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <div className="mr-auto flex rounded-[10px] bg-(--segment-track) p-[3px]">
              {(["Sections", "Markdown", "Preview"] as const).map((m) => (
                <Button
                  size="sm"
                  variant="ghost"
                  aria-pressed={mode === m}
                  className={mode === m ? "bg-(--segment-active) shadow-xs" : "text-muted-foreground"}
                  key={m}
                  onClick={() => setMode(m)}
                >
                  {m}
                </Button>
              ))}
            </div>
            {offer && text.trim() && (
              <Button
                size="sm"
                variant="outline"
                disabled={over || offer.instanceFull || offer.percent >= 100}
                onClick={improve}
              >
                <Sparkles />
                Improve with AI
              </Button>
            )}
          </div>
        </>
      )}
      <div
        key={review ? "review" : form ? "form" : conflict ? "conflict" : mode}
        className="plank-scroll min-h-20 min-w-0 flex-1 basis-auto overflow-y-auto overscroll-contain p-1 wrap-anywhere"
      >
        {review ? (
          <div className="grid gap-3">
            <p>
              {count(text)} → {count(review.content)} characters ({Math.abs(text.length - review.content.length)}{" "}
              {text.length >= review.content.length ? "saved" : "added"}). Verify rules and exceptions before saving.
            </p>
            {review.content.length > MAX_BOARD_MEMORY && (
              <p role="alert">Shorten the suggestion to 10,000 characters.</p>
            )}
            {review.warnings.map((w, i) => (
              <p className="rounded-lg bg-accent p-2" key={i}>
                Review · {w}
              </p>
            ))}
            <Button className="justify-self-start" variant="outline" size="sm" onClick={() => setCompare(!compare)}>
              {compare ? "Edit suggestion" : "Compare changes"}
            </Button>
            {compare ? (
              <Comparison before={text} after={review.content} />
            ) : (
              <Textarea
                aria-label="Suggested version"
                value={review.content}
                className="min-h-60"
                onChange={(e) => setReview({ ...review, content: e.target.value })}
              />
            )}
          </div>
        ) : conflict ? (
          <div className="grid gap-2">
            <p>Someone saved a newer version. Copy any changes you need into your draft below.</p>
            <h3>Latest saved memory</h3>
            <pre className="rounded-lg bg-muted p-2 whitespace-pre-wrap">{conflict.content}</pre>
            <h3>Your draft</h3>
            {rawEditor}
          </div>
        ) : form ? (
          <div className="grid gap-3">
            <h3 className="font-semibold">{form.note ? "New note" : part ? "Edit section" : "New section"}</h3>
            {form.note && (
              <select
                aria-label="Destination"
                className="w-full rounded-lg border bg-card p-2"
                value={form.index}
                onChange={(e) => setForm({ ...form, index: Number(e.target.value) })}
              >
                {sections.map((s, i) => (
                  <option key={i} value={i}>
                    {s.title}
                  </option>
                ))}
                <option value={-1}>New section</option>
              </select>
            )}
            {(!form.note || !part) && (
              <Input
                aria-label="Section title"
                placeholder={form.note ? "Section title (optional)" : "Section title"}
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
              />
            )}
            <Textarea
              aria-label={form.note ? "Memory note" : "Section content"}
              className="min-h-28"
              value={form.body}
              placeholder={
                examples[topics.indexOf(part?.title ?? form.title)] ??
                "Example: Ready means the requirements and copy are approved."
              }
              onChange={(e) => setForm({ ...form, body: e.target.value })}
            />
            {form.note && form.body.length > MAX_MEMORY_ENTRY && <p>Use 1,000 characters or fewer per note.</p>}
            {part && !form.note && (
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={
                    !form.index ||
                    form.body !== part.body ||
                    form.title !== (part.heading || part.label ? part.title : "")
                  }
                  onClick={() => {
                    arrange(form.index, -1);
                  }}
                >
                  <ArrowUp />
                  Up
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={
                    form.index === sections.length - 1 ||
                    form.body !== part.body ||
                    form.title !== (part.heading || part.label ? part.title : "")
                  }
                  onClick={() => {
                    arrange(form.index, 1);
                  }}
                >
                  <ArrowDown />
                  Down
                </Button>
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={() => {
                    arrange(form.index, 0);
                  }}
                >
                  <Trash2 />
                  Remove
                </Button>
              </div>
            )}
          </div>
        ) : mode === "Markdown" ? (
          rawEditor
        ) : mode === "Preview" ? (
          <div className="markdown">
            <ReplyMarkdown>{text}</ReplyMarkdown>
          </div>
        ) : !sections.length ? (
          <div className="grid justify-items-center gap-3 rounded-xl border border-dashed p-6 text-center">
            <h3 className="font-semibold">What should AI remember?</h3>
            <p>Start with one rule, such as “Only use Bug for production regressions.”</p>
            <div className="flex flex-wrap justify-center gap-2">
              <Button variant="outline" onClick={() => setMode("Markdown")}>
                Paste context
              </Button>
              <Button variant="outline" onClick={() => update(topics.map((t) => "## " + t).join("\n\n"))}>
                Use a template
              </Button>
            </div>
          </div>
        ) : (
          <div className="divide-y divide-border">
            {sections.map((s, i) => (
              <div key={i + s.title} className="flex items-start gap-2 py-2">
                <details open className="min-w-0 flex-1">
                  <summary className="cursor-pointer py-1.5 font-semibold">{s.title}</summary>
                  <div className="markdown max-w-[76ch] pb-2 pl-4">
                    {s.body ? (
                      <ReplyMarkdown>{s.body}</ReplyMarkdown>
                    ) : (
                      <p className="text-muted-foreground">
                        {examples[topics.indexOf(s.title)] ?? "Add context here."}
                      </p>
                    )}
                  </div>
                </details>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={"Edit " + s.title}
                  onClick={() =>
                    setForm({ index: i, note: false, title: s.heading || s.label ? s.title : "", body: s.body })
                  }
                >
                  Edit
                </Button>
              </div>
            ))}
            <Button className="mt-2" size="sm" variant="ghost" onClick={() => add(false)}>
              <Plus />
              Add section
            </Button>
          </div>
        )}
      </div>
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {!review && !form && text.length >= 8000 && (
        <p className={over ? "text-destructive" : "text-muted-foreground"}>
          {over
            ? "Shorten your draft to 10,000 characters to save."
            : "Long memory uses more AI allowance on every turn. Consider removing repetition."}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-end gap-2 border-t pt-3">
        {busy ? (
          <span role="status">Working…</span>
        ) : review ? (
          <>
            <Button variant="ghost" onClick={() => setReview(null)}>
              Discard
            </Button>
            <Button
              disabled={!review.content.trim() || review.content.length > MAX_BOARD_MEMORY}
              onClick={() => {
                setUndo(text);
                update(review.content);
                setReview(null);
                setMode("Sections");
              }}
            >
              Use suggested version
            </Button>
          </>
        ) : form ? (
          <>
            <Button
              variant="ghost"
              onClick={() => {
                setForm(null);
                setError("");
              }}
            >
              Cancel
            </Button>
            <Button
              disabled={
                form.note
                  ? !form.body.trim() || form.body.length > MAX_MEMORY_ENTRY
                  : !form.title.trim() && !form.body.trim()
              }
              onClick={apply}
            >
              Apply to draft
            </Button>
          </>
        ) : conflict ? (
          <>
            <Button
              variant="ghost"
              onClick={() => {
                if (confirm("Discard your draft?")) {
                  setBase(conflict);
                  update(conflict.content);
                  setConflict(null);
                  setUndo(null);
                }
              }}
            >
              Load latest
            </Button>
            <Button
              onClick={() => {
                setBase(conflict);
                setConflict(null);
              }}
            >
              Keep merged draft
            </Button>
          </>
        ) : (
          <>
            <span className="mr-auto text-xs text-muted-foreground tabular-nums">
              {count(text)} / 10,000{dirty && " · Unsaved"}
            </span>
            {undo !== null && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  update(undo);
                  setUndo(null);
                }}
              >
                Undo rewrite
              </Button>
            )}
            {onClose && (
              <Button size="sm" variant="ghost" onClick={onClose}>
                Back to chat
              </Button>
            )}
            {dirty && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  if (confirm("Discard unsaved changes?")) {
                    update(base.content);
                    setUndo(null);
                  }
                }}
              >
                Cancel
              </Button>
            )}
            <Button size="sm" disabled={!dirty || over} onClick={save}>
              Save memory
            </Button>
          </>
        )}
      </div>
    </fieldset>
  );
}
