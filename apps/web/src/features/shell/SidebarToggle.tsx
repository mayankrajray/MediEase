"use client";

import { PanelLeft } from "lucide-react";
import { useSyncExternalStore } from "react";

import { readCollapsed, setCollapsed, subscribeCollapsed } from "@/lib/shell/sidebar";

/**
 * M10-P2b (issue #100): the header button that hides or shows the sidebar on desktop (from `lg`
 * up). Shown only at `lg`; below it the "Menu" button opens the off-canvas drawer instead. The
 * label and `aria-expanded` name the current state.
 */
export function SidebarToggle() {
  const collapsed = useSyncExternalStore(subscribeCollapsed, readCollapsed, () => false);
  const label = collapsed ? "Show the sidebar" : "Hide the sidebar";

  return (
    <button
      type="button"
      aria-label={label}
      aria-expanded={!collapsed}
      title={label}
      onClick={() => setCollapsed(!collapsed)}
      className="hidden size-9 shrink-0 place-items-center rounded-lg border border-line bg-surface text-slate-700 transition-colors duration-200 ease-brand hover:border-slate-300 hover:bg-slate-100 hover:text-slate-900 lg:grid"
    >
      <PanelLeft aria-hidden="true" className="size-4.5" />
    </button>
  );
}
