"use client";

import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { useEffect } from "react";

import { Emblem } from "@/components/ui/Logo";
import { setCollapsed, subscribeCollapsed } from "@/lib/shell/sidebar";

/**
 * M10-P2b (issue #100): the sidebar's own hide/show control, in the sidebar head beside the logo
 * (desktop, from `lg` up; below it the header's "Menu" opens the drawer instead).
 *
 * Both buttons are always rendered; `sidebar.css` shows the one that fits the `sidebar-collapsed`
 * class on <html>, which `SidebarScript` sets before paint, so the right button is there from the
 * first frame and server and client render the same markup. Open: "Hide the sidebar" sits at the
 * right of the logo. Collapsed: the rail shows only the emblem, and the emblem is the "Show the
 * sidebar" button, turning into the panel icon on hover or keyboard focus.
 */
export function SidebarToggle() {
  // Another tab changed the choice: follow it (the class is applied by the subscription).
  useEffect(() => subscribeCollapsed(() => {}), []);

  return (
    <>
      <button
        type="button"
        aria-label="Hide the sidebar"
        aria-expanded={true}
        title="Hide the sidebar"
        onClick={() => setCollapsed(true)}
        className="sidebar-btn sidebar-collapse"
      >
        <PanelLeftClose aria-hidden="true" className="size-4.5" />
      </button>
      <button
        type="button"
        aria-label="Show the sidebar"
        aria-expanded={false}
        title="Show the sidebar"
        onClick={() => setCollapsed(false)}
        className="sidebar-btn sidebar-expand"
      >
        <Emblem className="sidebar-expand-logo size-7" />
        <PanelLeftOpen aria-hidden="true" className="sidebar-expand-icon size-5" />
      </button>
    </>
  );
}
