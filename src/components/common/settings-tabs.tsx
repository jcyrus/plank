"use client";

import { Tabs } from "@base-ui/react/tabs";
import { type ReactNode, useSyncExternalStore } from "react";
import { SidebarRevealButton } from "./workspace-shell";

function subscribe(update: () => void) {
  window.addEventListener("hashchange", update);
  return () => window.removeEventListener("hashchange", update);
}

export function selectSettingsTab(value: string) {
  // Keep Next's canonical URL in sync so server action refreshes retain the tab.
  history.pushState(null, "", "#" + value);
  window.dispatchEvent(new HashChangeEvent("hashchange"));
  window.scrollTo(0, 0);
}

type Section = { id: string; name: string; content: ReactNode };

export function SettingsTabs({ title, back, sections }: {
  title: string;
  back?: ReactNode;
  sections: [Section, ...Section[]];
}) {
  const hash = useSyncExternalStore(subscribe, () => location.hash.slice(1), () => "");
  const active = sections.find(({ id }) => id === hash) ?? sections[0];

  return (
    <Tabs.Root
      data-inline-sidebar-reveal=""
      className="mx-auto w-full max-w-4xl"
      value={active.id}
      onValueChange={(value) => {
        if (typeof value !== "string") return;
        selectSettingsTab(value);
      }}
    >
      <header className="sticky top-0 z-20 -mt-4 mb-5 grid gap-3 bg-background py-4 md:-mt-5 md:pt-5">
        {back}
        <div className="flex items-center gap-2">
          <SidebarRevealButton />
          <h1>{title}</h1>
        </div>
        <Tabs.List aria-label={title} className="flex w-full rounded-[10px] bg-(--segment-track) p-[3px] sm:w-fit">
          {sections.map(({ id, name }) => (
            <Tabs.Tab
              key={id}
              value={id}
              className="min-h-10 flex-1 rounded-[7px] px-1 text-[13px] font-medium text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-active:bg-(--segment-active) data-active:text-foreground data-active:shadow-xs sm:min-h-8 sm:min-w-24 sm:px-4"
            >
              {name}
            </Tabs.Tab>
          ))}
        </Tabs.List>
      </header>
      {sections.map(({ id, content }) => (
        <Tabs.Panel key={id} value={id} keepMounted className="grid gap-5 outline-offset-4 [&[hidden]]:hidden">
          {content}
        </Tabs.Panel>
      ))}
    </Tabs.Root>
  );
}
