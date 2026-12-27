"use client";

import { SignalFlag } from "@/components/common/signal-flag";
import { ACCENTS, type Accent } from "@/lib/roles";

const NAMES: Record<Accent, string> = {
  harbor: "Harbor blue",
  kelp: "Kelp green",
  signal: "Signal red",
  brass: "Brass",
  plum: "Plum",
  slate: "Slate",
};

export function AccentPicker({ slug, defaultValue }: { slug: string; defaultValue: Accent }) {
  return (
    <fieldset className="grid gap-2">
      <legend className="mb-1 text-[13px] font-medium">Flag colour</legend>
      <div className="flex flex-wrap gap-2">
        {ACCENTS.map((accent) => (
          <label
            key={accent}
            title={NAMES[accent]}
            className="cursor-pointer rounded-[10px] border border-transparent p-1.5 transition-[background-color,border-color,box-shadow] has-checked:border-ring/50 has-checked:bg-primary/[0.08] has-checked:ring-2 has-checked:ring-ring/40 has-focus-visible:ring-3 has-focus-visible:ring-ring/40 hover:bg-accent"
          >
            <input type="radio" name="accent" value={accent} defaultChecked={accent === defaultValue} className="sr-only" />
            <SignalFlag slug={slug} accent={accent} className="size-7 rounded-[6px]" />
            <span className="sr-only">{NAMES[accent]}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
