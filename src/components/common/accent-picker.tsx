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
    <fieldset className="grid gap-1.5">
      <legend className="mb-1.5 font-medium">Flag colour</legend>
      <div className="flex flex-wrap gap-2">
        {ACCENTS.map((accent) => (
          <label
            key={accent}
            title={NAMES[accent]}
            className="cursor-pointer rounded-md p-1 ring-ring has-checked:bg-accent has-checked:ring-2 has-focus-visible:ring-3"
          >
            <input type="radio" name="accent" value={accent} defaultChecked={accent === defaultValue} className="sr-only" />
            <SignalFlag slug={slug} accent={accent} className="size-7" />
            <span className="sr-only">{NAMES[accent]}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
