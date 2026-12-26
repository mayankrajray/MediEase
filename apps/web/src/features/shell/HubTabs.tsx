"use client";

import Link from "next/link";

import { onPath } from "./nav";

export interface HubTab {
  readonly href: string;
  readonly label: string;
  /** Shown after the label in brackets ("Booking requests (2)"); none while it is loading. */
  readonly count?: string;
}

/**
 * M10-P5c (issue #114, developer's Q1 and Q2), to mediease_owner_redesign.html: the pages of one
 * of the owner's hubs as tabs above each of them. They are links, not a tab widget: each page
 * keeps its own URL, so links, bookmarks and Back work as before. The current page is marked
 * with `aria-current`. The row wraps on a narrow screen rather than hiding a tab. Styled in
 * clinic.css (plain CSS).
 */
export function HubTabs({ label, tabs, pathname }: Readonly<{ label: string; tabs: readonly HubTab[]; pathname: string }>) {
  return (
    <nav aria-label={label} className="hub-tabs">
      <ul className="hub-tabs-list">
        {tabs.map((tab) => (
          <li key={tab.href}>
            <Link href={tab.href} aria-current={onPath(pathname, tab.href) ? "page" : undefined} className="hub-tab">
              {tab.label}
              {tab.count !== undefined && ` (${tab.count})`}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
