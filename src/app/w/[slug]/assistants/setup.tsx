"use client";

import { CheckIcon, CopyIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface Guide {
  name: string;
  who: string;
  steps: { text: string; copy?: string }[];
}

const guides = (address: string): Guide[] => [
  {
    name: "Claude",
    who: "Works with any Claude plan. On Team and Enterprise, an owner adds it first.",
    steps: [
      { text: "In Claude, open Settings, then Connectors." },
      { text: "Choose Add custom connector and paste this address:", copy: address },
      { text: "Choose Connect. Claude sends you back here to approve it." },
    ],
  },
  {
    name: "ChatGPT",
    who: "Works with ChatGPT Business, Enterprise and Edu, on the web. An admin may need to add it first.",
    steps: [
      { text: "In ChatGPT's settings, add a custom MCP server." },
      { text: "Paste this address and choose OAuth:", copy: address },
      { text: "Sign in when asked. ChatGPT sends you back here to approve it." },
    ],
  },
  {
    name: "Gemini",
    who: "Works with personal Google accounts in the US, for adults, in English and with History on.",
    steps: [
      { text: "On the Gemini website, open your connected apps and add a custom app." },
      { text: "Paste this address:", copy: address },
      { text: "Sign in when asked. Gemini sends you back here to approve it." },
    ],
  },
  {
    name: "Terminal",
    who: "For Claude Code and Gemini CLI.",
    steps: [
      { text: "Claude Code: run this, then type /mcp to sign in.", copy: `claude mcp add --transport http plank ${address}` },
      { text: "Gemini CLI: run this, then type /mcp auth plank to sign in.", copy: `gemini mcp add --transport http plank ${address}` },
    ],
  },
];

export function Setup({ address, viewer }: { address: string; viewer: boolean }) {
  const all = guides(address);
  const [current, setCurrent] = useState(all[0]!.name);
  const guide = all.find(({ name }) => name === current)!;
  return (
    <section className="grid gap-3" aria-labelledby="connect">
      <h2 id="connect">Connect an assistant</h2>
      <div className="grid gap-4 rounded-2xl border border-border/80 bg-card p-5 shadow-(--card-shadow)">
        <div role="group" aria-label="Assistant" className="flex flex-wrap gap-1.5">
          {all.map(({ name }) => (
            <Button key={name} size="sm" variant={name === current ? "secondary" : "ghost"} aria-pressed={name === current} onClick={() => setCurrent(name)}>
              {name}
            </Button>
          ))}
        </div>
        <p className="text-[13px] text-muted-foreground">{guide.who}</p>
        <ol className={cn("grid gap-3 pl-5", guide.name === "Terminal" ? "list-disc" : "list-decimal")}>
          {guide.steps.map(({ text, copy }) => (
            <li key={text}>
              {text}
              {copy && <CopyLine key={copy} text={copy} />}
            </li>
          ))}
        </ol>
        {viewer && (
          <p className="text-[13px] text-muted-foreground">
            You are a viewer here, so your assistant can read but not create tasks, except on boards where you can edit.
          </p>
        )}
      </div>
    </section>
  );
}

function CopyLine({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);
  async function copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      window.prompt("Copy this:", text);
    }
  }
  return (
    <span className="mt-1.5 flex items-center gap-2 rounded-xl border border-border/75 bg-column/35 py-1.5 pr-1.5 pl-3">
      <code className="min-w-0 flex-1 font-mono text-[12px] break-all">{text}</code>
      <Button variant="outline" size="sm" onClick={() => void copy()}>
        {copied ? <CheckIcon /> : <CopyIcon />}
        <span aria-live="polite">{copied ? "Copied" : "Copy"}</span>
      </Button>
    </span>
  );
}
