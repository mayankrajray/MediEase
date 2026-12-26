"use client";

import * as RadixTabs from "@radix-ui/react-tabs";
import type { ReactNode } from "react";

import { cx } from "./cx";

/**
 * Tabs on the Radix headless primitive (M6-P1, decision 2 as amended: our look, a headless
 * primitive where the interaction is worth not re-implementing). Radix gives the WAI-ARIA tabs
 * pattern: `tablist`, `tab` and `tabpanel` wired to each other, roving focus, arrow keys, Home and
 * End, and automatic activation. Only the styling is ours.
 *
 * M10-P5b: `header` places the tab list elsewhere on the page (beside the title, say); the tab
 * list and its panels must share one Radix root, so the header is rendered inside it.
 */
export interface TabItem {
  readonly value: string;
  readonly label: string;
  readonly content: ReactNode;
}

export function Tabs({
  label,
  items,
  defaultValue,
  header,
}: {
  /** Names the tab list for screen readers ("Today's views"). */
  label: string;
  items: readonly TabItem[];
  defaultValue?: string;
  /** Renders what comes above the panels, given the tab list to place in it. */
  header?: (list: ReactNode) => ReactNode;
}) {
  const list = (
    <RadixTabs.List
      aria-label={label}
      className={cx(
        "inline-flex gap-1 rounded-lg border border-slate-200 bg-surface p-1 shadow-card",
        header === undefined && "mb-4",
      )}
    >
      {items.map((item) => (
        <RadixTabs.Trigger
          key={item.value}
          value={item.value}
          className="min-h-9 rounded-md px-3 py-1.5 font-medium text-slate-700 transition-colors hover:bg-slate-100 motion-reduce:transition-none data-[state=active]:bg-primary data-[state=active]:text-white"
        >
          {item.label}
        </RadixTabs.Trigger>
      ))}
    </RadixTabs.List>
  );
  return (
    <RadixTabs.Root defaultValue={defaultValue ?? items[0]?.value}>
      {header === undefined ? list : header(list)}
      {items.map((item) => (
        <RadixTabs.Content
          key={item.value}
          value={item.value}
          className="focus-visible:outline-offset-4"
        >
          {item.content}
        </RadixTabs.Content>
      ))}
    </RadixTabs.Root>
  );
}
