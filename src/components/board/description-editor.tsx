"use client";

import { Toolbar } from "@base-ui/react/toolbar";
import type { Editor } from "@tiptap/core";
import { Placeholder } from "@tiptap/extensions";
import { Fragment, Slice } from "@tiptap/pm/model";
import { EditorContent, useEditor, useEditorState } from "@tiptap/react";
import {
  BoldIcon,
  CodeIcon,
  HeadingIcon,
  ItalicIcon,
  LinkIcon,
  ListChecksIcon,
  ListIcon,
  ListOrderedIcon,
  type LucideIcon,
  SquareCodeIcon,
  StrikethroughIcon,
  TableIcon,
  TextQuoteIcon,
} from "lucide-react";
import { useImperativeHandle, useRef, useState } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { readFormatted, readMarkdown, richTextExtensions, survives, writeMarkdown } from "@/lib/rich-text";
import { cn } from "@/lib/utils";
import type { Person } from "@/services/boards";
import { matchPeople } from "./mention-textarea";
import { type DescriptionEditorProps, type DescriptionHandle, PlainDescription } from "./plain-description";
import { type Choice, suggest, SuggestionMenu, SuggestionStore } from "./suggestion-menu";

const TABLE = { rows: 3, cols: 2, withHeaderRow: true };

const BLOCKS: (Omit<Choice, "pick"> & { apply: (chain: ReturnType<Editor["chain"]>) => ReturnType<Editor["chain"]> })[] = [
  { id: "heading", label: "Heading", apply: (chain) => chain.setHeading({ level: 2 }) },
  { id: "subheading", label: "Subheading", apply: (chain) => chain.setHeading({ level: 3 }) },
  { id: "bullets", label: "Bulleted list", apply: (chain) => chain.toggleBulletList() },
  { id: "numbers", label: "Numbered list", apply: (chain) => chain.toggleOrderedList() },
  { id: "checklist", label: "Checklist", apply: (chain) => chain.toggleTaskList() },
  { id: "quote", label: "Quote", apply: (chain) => chain.toggleBlockquote() },
  { id: "code", label: "Code block", apply: (chain) => chain.toggleCodeBlock() },
  { id: "table", label: "Table", apply: (chain) => chain.insertTable(TABLE) },
  { id: "divider", label: "Divider", apply: (chain) => chain.setHorizontalRule() },
];

/** Edits a description as it will look. Text the editor cannot hold faithfully is edited as Markdown. */
export default function DescriptionEditor(props: DescriptionEditorProps) {
  const { initial, onDirty, handle } = props;
  const [text, setText] = useState(initial);
  const [mode, setMode] = useState<"rich" | "plain">(() => (survives(initial) ? "rich" : "plain"));
  const [blocked, setBlocked] = useState(mode === "plain");
  const current = useRef<DescriptionHandle>(null);
  useImperativeHandle(handle, () => ({ read: () => current.current?.read() ?? text }), [text]);

  function change(next: typeof mode) {
    const value = current.current?.read() ?? text;
    const refused = next === "rich" && !survives(value);
    setBlocked(refused);
    if (refused) return;
    setText(value);
    setMode(next);
  }

  // Each mode starts from the text the other left. Only a change from the saved text counts as unsaved.
  const shared = { ...props, initial: text, handle: current, onDirty: (dirty: boolean) => onDirty(dirty || text !== initial) };
  return (
    <div className="grid gap-2">
      {mode === "rich" ? <RichText {...shared} /> : <PlainDescription {...shared} />}
      <div className="flex items-start justify-between gap-3 text-xs text-muted-foreground">
        <p role="status" className="py-1">
          {blocked
            ? "This text has something only Markdown can hold, such as a remote image or HTML, so it is edited as Markdown."
            : mode === "rich"
              ? "Type / for headings, lists and tables."
              : "Markdown supported."}
        </p>
        <Button variant="ghost" size="xs" onClick={() => change(mode === "rich" ? "plain" : "rich")}>
          {mode === "rich" ? "Edit as Markdown" : "Edit as rich text"}
        </Button>
      </div>
    </div>
  );
}

const choices = (people: Person[], onMention: (userId: string) => void, query: string): Choice[] =>
  matchPeople(people, query).map(({ id, name }) => ({
    id,
    label: name,
    pick(editor, range) {
      // Plain text, as in comments. Who to notify travels beside it.
      editor.chain().focus().insertContentAt(range, { type: "text", text: `@${name} ` }).run();
      onMention(id);
    },
  }));

function RichText({ label = "Description", placeholder = "Add details, steps or links", autoFocus = true, pasteImages, imageSource, initial, people, onMention, onDirty, onSave, handle }: DescriptionEditorProps) {
  const [menu] = useState(() => new SuggestionStore());
  const [extensions] = useState(() => [
    ...richTextExtensions.map(ext => ext.name === "taskImage" ? ext.configure({ source: imageSource }) : ext),
    Placeholder.configure({ placeholder }),
    suggest(menu, {
      name: "mentionMenu",
      label: "People to mention",
      char: "@",
      allowSpaces: true,
      find: (query) => choices(people, onMention, query),
    }),
    suggest(menu, {
      name: "blockMenu",
      label: "Blocks to insert",
      char: "/",
      startOfLine: true,
      find: (query) =>
        BLOCKS.filter(({ label }) => label.toLowerCase().includes(query)).map(({ apply, ...block }) => ({
          ...block,
          pick: (editor, range) => void apply(editor.chain().focus().deleteRange(range)).run(),
        })),
    }),
  ]);
  const [content] = useState(() => {
    const doc = readMarkdown(initial);
    const blocks = doc.content ?? [];
    // The editor keeps an empty line after a closing list or table. Having it from the start means that
    // a mere click is not an edit.
    return blocks.at(-1)?.type === "paragraph" ? doc : { ...doc, content: [...blocks, { type: "paragraph" }] };
  });
  const editor = useEditor({
    extensions,
    content,
    autofocus: autoFocus && "end",
    // Safe, as this only ever runs in the browser. Under Next.js the default is to wait.
    immediatelyRender: true,
    shouldRerenderOnTransaction: false,
    editorProps: {
      attributes: { role: "textbox", "aria-multiline": "true", "aria-label": label, class: "markdown rich-text" },
      handleKeyDown(_, event) {
        if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey)) return false;
        onSave();
        return true;
      },
      handlePaste(view, event) {
        if (!view.state.selection.$from.parent.type.spec.code) {
          const ids = pasteImages(event.clipboardData);
          if (ids) {
            if (ids.length) {
              const nodes = ids.map(id => view.state.schema.nodes.taskImage!.create({ id, alt: "Screenshot" }));
              view.dispatch(view.state.tr.replaceSelection(new Slice(Fragment.fromArray(nodes), 0, 0)).scrollIntoView());
            }
            return true;
          }
        }
        const text = event.clipboardData?.getData("text/plain");
        const { $from } = view.state.selection;
        // Text copied from a page brings its own formatting, and code is pasted as it is.
        if (!text || event.clipboardData?.types.includes("text/html") || $from.parent.type.spec.code) return false;
        const doc = readFormatted(text);
        if (!doc) return false;
        view.dispatch(view.state.tr.replaceSelection(Slice.maxOpen(view.state.schema.nodeFromJSON(doc).content)).scrollIntoView());
        return true;
      },
    },
    onUpdate: ({ editor }) => onDirty(!start.eq(editor.state.doc)),
  });
  const [start] = useState(() => editor.state.doc);
  useImperativeHandle(
    handle,
    () => ({
      // Untouched text goes back exactly as it came.
      read: () => (start.eq(editor.state.doc) ? initial : writeMarkdown(editor.getJSON())),
    }),
    [editor, initial, start],
  );
  return (
    <div className="overflow-hidden rounded-xl border border-input bg-card transition-[border-color,box-shadow] focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/30 dark:bg-white/[0.04]">
      <Tools editor={editor} />
      <div className="relative">
        <EditorContent editor={editor} />
        <SuggestionMenu store={menu} />
      </div>
    </div>
  );
}

function Tools({ editor }: { editor: Editor }) {
  const [address, setAddress] = useState<string | null>(null);
  const [refused, setRefused] = useState(false);
  const on = useEditorState({
    editor,
    selector: ({ editor }) => ({
      bold: editor.isActive("bold"),
      italic: editor.isActive("italic"),
      strike: editor.isActive("strike"),
      code: editor.isActive("code"),
      link: editor.isActive("link"),
      heading: editor.isActive("heading"),
      bullets: editor.isActive("bulletList"),
      numbers: editor.isActive("orderedList"),
      tasks: editor.isActive("taskList"),
      quote: editor.isActive("blockquote"),
      block: editor.isActive("codeBlock"),
      table: editor.isActive("table"),
    }),
  });
  const run = () => editor.chain().focus();
  const tools: [keyof typeof on, string, LucideIcon, () => void][] = [
    ["bold", "Bold", BoldIcon, () => run().toggleBold().run()],
    ["italic", "Italic", ItalicIcon, () => run().toggleItalic().run()],
    ["strike", "Strikethrough", StrikethroughIcon, () => run().toggleStrike().run()],
    ["code", "Code", CodeIcon, () => run().toggleCode().run()],
    [
      "link",
      "Link",
      LinkIcon,
      () => {
        setRefused(false);
        setAddress((open) => (open === null ? String(editor.getAttributes("link").href ?? "") : null));
      },
    ],
    ["heading", "Heading", HeadingIcon, () => run().toggleHeading({ level: 2 }).run()],
    ["bullets", "Bulleted list", ListIcon, () => run().toggleBulletList().run()],
    ["numbers", "Numbered list", ListOrderedIcon, () => run().toggleOrderedList().run()],
    ["tasks", "Checklist", ListChecksIcon, () => run().toggleTaskList().run()],
    ["quote", "Quote", TextQuoteIcon, () => run().toggleBlockquote().run()],
    ["block", "Code block", SquareCodeIcon, () => run().toggleCodeBlock().run()],
    [
      "table",
      on.table ? "Remove table" : "Table",
      TableIcon,
      () => (on.table ? run().deleteTable().run() : run().insertTable(TABLE).run()),
    ],
  ];

  function applyLink() {
    const typed = address?.trim() ?? "";
    if (!typed) {
      run().extendMarkRange("link").unsetLink().run();
      return setAddress(null);
    }
    const href = /^[a-z][a-z\d+.-]*:/i.test(typed) ? typed : `https://${typed}`;
    const { empty } = editor.state.selection;
    const linked =
      empty && !on.link
        ? /^(https?|mailto|tel):/i.test(href) &&
          run().insertContent({ type: "text", text: typed, marks: [{ type: "link", attrs: { href } }] }).run()
        : run().extendMarkRange("link").setLink({ href }).run();
    setRefused(!linked);
    if (linked) setAddress(null);
  }

  return (
    <div className="border-b bg-column/55">
      <Toolbar.Root aria-label="Formatting" className="flex flex-wrap gap-0.5 p-1.5">
        {tools.map(([key, label, Icon, act]) => (
          <Toolbar.Button
            key={key}
            aria-label={label}
            aria-pressed={on[key]}
            title={label}
            // Keeps the selection the button is about to change.
            onMouseDown={(event) => event.preventDefault()}
            onClick={act}
            className={cn(
              buttonVariants({ variant: "ghost", size: "icon-sm" }),
              "text-muted-foreground aria-pressed:bg-accent aria-pressed:text-foreground",
            )}
          >
            <Icon />
          </Toolbar.Button>
        ))}
      </Toolbar.Root>
      {address !== null && (
        <div className="flex flex-wrap items-center gap-1.5 border-t p-1.5">
          <Input
            autoFocus
            aria-label="Link address"
            aria-invalid={refused}
            placeholder="https://"
            value={address}
            onChange={(event) => setAddress(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                applyLink();
              }
              if (event.key !== "Escape") return;
              // Closes this row, not the task.
              event.preventDefault();
              event.stopPropagation();
              setAddress(null);
              editor.commands.focus();
            }}
            className="h-7 min-w-40 flex-1"
          />
          <Button size="sm" onClick={applyLink}>
            {address.trim() || !on.link ? "Set link" : "Remove link"}
          </Button>
          {refused && (
            <p role="alert" className="w-full text-destructive">
              That address cannot be linked. Use one that starts with https://.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
