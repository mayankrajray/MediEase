import type { LucideIcon } from "lucide-react";

import type { components } from "@/lib/api/schema";

export type Permission = components["schemas"]["Permission"];

export interface NavItem {
  readonly href: string;
  readonly label: string;
  /** M7c-P7 (M3): a decorative icon beside the label; the label stays the link's name. */
  readonly icon?: LucideIcon;
  /** M7c-P7 (M3): the section it belongs to; consecutive items of one group share a heading. */
  readonly group?: string;
  /** Shown only to roles holding this permission. Omitted = every signed-in member. */
  readonly requires?: Permission;
  /**
   * M10-P5c (issue #114): a hub's pages, shown as tabs above each of them (the owner's sidebar).
   * The hub links to the first tab the role may see, and is left out when it may see none.
   */
  readonly tabs?: readonly NavItem[];
}

/**
 * The items a role should see. A convenience only (M1-P6 design, concept 3):
 * hiding a link protects nothing; the API refuses what the role may not do.
 *
 * From M6a-P6 each workspace has its own list (`WORKSPACE_NAV` in `workspace.ts`). A page is
 * added to a list in the same change that creates it, so the menu never links to something that
 * does not exist yet.
 */
export function visibleNav(permissions: readonly Permission[], items: readonly NavItem[]): readonly NavItem[] {
  return items.flatMap((item) => {
    if (item.tabs === undefined) return item.requires === undefined || permissions.includes(item.requires) ? [item] : [];
    const tabs = visibleNav(permissions, item.tabs);
    const first = tabs[0];
    return first === undefined ? [] : [{ ...item, href: first.href, tabs }];
  });
}

/** This path is the page itself or one under it (`/bills` and `/bills/<id>`). */
export function onPath(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** M10-P5c: the hub this path belongs to, if it is one of a hub's pages. */
export function currentHub(items: readonly NavItem[], pathname: string): NavItem | undefined {
  return items.find((item) => item.tabs?.some((tab) => onPath(pathname, tab.href)) === true);
}
