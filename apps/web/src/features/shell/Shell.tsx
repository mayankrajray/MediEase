"use client";

import { Menu as MenuIcon, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Fragment, useId, useState, type ReactNode } from "react";

import { Drawer } from "@/components/Drawer";
import { Button } from "@/components/ui/Button";
import { cx } from "@/components/ui/cx";
import { Logo } from "@/components/ui/Logo";
import { MotionProvider } from "@/components/ui/Motion";
import { ThemeToggle } from "@/features/theme/ThemeToggle";

import "./sidebar.css";
import { RailTooltip, useRail } from "./RailTooltip";
import { SidebarToggle } from "./SidebarToggle";
import { SignOutButton } from "./SignOutButton";

export interface ShellLink {
  readonly href: string;
  readonly label: string;
  /** Current only on this exact path (a section whose pages are its siblings' parent, like /ops). */
  readonly exact?: boolean;
  /** M10-P5c: other pages that make it current (a hub's tabs). */
  readonly match?: readonly string[];
  /** M6b-P5 (R45): a count waiting there, shown beside the label and read as words. */
  readonly badge?: number;
  /** M10-P2c: what the badge counts, for screen readers ("waiting" when not given). */
  readonly badgeLabel?: string;
  /** M10-P5a: the badge's text when it is not the count itself (Dues: "₹4k"). */
  readonly badgeText?: string;
  /** M10-P5a: the brand's tint instead of the neutral pill (follow-ups due). */
  readonly badgeTone?: "brand";
  /** M7c-P7 (M3): a decorative icon before the label. */
  readonly icon?: LucideIcon;
  /** M7c-P7 (M3): consecutive links of one group sit under its heading. */
  readonly group?: string;
}

/**
 * The frame shared by the clinic workspace and the ops console (M6-P1 decision 4A, M6-P2
 * decision 7A). Responsive from 360 px: from 1024 px the navigation is a left sidebar; below it a
 * Menu button opens the same links in a drawer (a native `<dialog>`: focus stays inside, Escape
 * closes), which on a phone also holds Sign out. A skip link, one `banner`, one `navigation`
 * named `navLabel` and one `main` for keyboard and screen-reader users. Motion is available to
 * every screen inside.
 */
export function Shell({
  navLabel,
  links,
  identity,
  person,
  tools,
  notice,
  footer,
  actions,
  frameClass,
  children,
}: {
  navLabel: string;
  links: readonly ShellLink[];
  /** Where you are: the clinic (or its switcher) and your role, or "Ops console". */
  identity: ReactNode;
  /** Who you are, beside Sign out (hidden on a phone, shown in the menu instead). */
  person: string;
  /** Header tools for the screen's work, such as the patient search. */
  tools?: ReactNode;
  /** A line under the header for the whole workspace (a clinic still being set up). */
  notice?: ReactNode;
  /**
   * M10-P2c (issue #102): the foot of the sidebar (desktop), such as the ops profile card. When
   * given it holds who you are and Sign out, so the header stops repeating them from `lg` up;
   * below `lg` the header and the Menu drawer still show them.
   */
  footer?: ReactNode;
  /** M10-P2c: the header's right end, before the theme switch (the ops console's Create clinic). */
  actions?: ReactNode;
  /** M10-P2c: a class on the frame's root, for a surface's own look (the ops console's `ops-frame`). */
  frameClass?: string;
  children: ReactNode;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const shownName = displayName(person);
  const rail = useRail();
  // From lg up the sidebar's footer, when there is one, says who you are and holds Sign out.
  const inFooter = footer !== undefined ? "lg:hidden" : undefined;

  return (
    <MotionProvider>
      {/* M10-P5a: `shell-frame` carries the frame's look (sidebar.css), for ops and clinic alike. */}
      <div className={cx("shell-frame min-h-screen bg-canvas lg:flex", frameClass)}>
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-30 focus:rounded focus:bg-surface focus:p-2"
        >
          Skip to content
        </a>

        {/* M10-P2b: when collapsed, the rail names its links in a bubble and opens on a click in
            its empty space (RailTooltip.tsx); the emblem button is the keyboard way to open it. */}
        <aside
          {...rail.handlers}
          className="app-sidebar hidden border-r border-line bg-surface lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-64 lg:shrink-0 lg:flex-col lg:overflow-y-auto"
        >
          {/* M10-P2b (issue #100): the logo with the hide/show control beside it. */}
          <div className="sidebar-head flex items-center justify-between gap-2 px-5 py-4">
            <span className="sidebar-brand">
              <Brand />
            </span>
            <SidebarToggle />
          </div>
          <NavLinks label={navLabel} links={links} />
          {footer !== undefined && <div className="sidebar-foot">{footer}</div>}
        </aside>
        <RailTooltip tip={rail.tip} />

        <div className="shell-column flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-20 border-b border-line bg-surface/95 backdrop-blur supports-[backdrop-filter]:bg-surface/85">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3">
              <div className="order-1 flex min-w-0 flex-1 items-center gap-x-3 sm:flex-wrap sm:gap-y-2 lg:flex-none">
                <Button
                  variant="secondary"
                  size="sm"
                  className="shell-menu lg:hidden"
                  aria-haspopup="dialog"
                  aria-expanded={menuOpen}
                  onClick={() => setMenuOpen(true)}
                  icon={<MenuIcon className="size-4" />}
                >
                  <span className="shell-menu-label">Menu</span>
                </Button>
                <span className="shell-brand-compact shrink-0 lg:hidden">
                  <Brand compact />
                </span>
                {identity}
              </div>

              <div className="order-2 flex items-center gap-3 lg:order-3">
                {actions}
                {/* M10-P2a (issue #98): the light/dark switch, on phones too. */}
                <span className="shell-theme contents">
                  <ThemeToggle />
                </span>
                <span className={cx("hidden max-w-48 truncate text-sm font-medium text-slate-800 sm:inline", inFooter)}>{shownName}</span>
                <span className={cx("hidden sm:inline-flex", inFooter)}>
                  <SignOutButton />
                </span>
              </div>

              {tools !== undefined && (
                <div className="shell-tools order-3 flex w-full items-center gap-2 lg:order-2 lg:w-auto lg:flex-1">{tools}</div>
              )}
            </div>
          </header>

          {notice}

          <main id="main" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 p-4 sm:p-6">
            {children}
          </main>
        </div>
      </div>

      {menuOpen && (
        <Drawer title="Menu" side="left" onClose={() => setMenuOpen(false)}>
          <p className="text-sm text-slate-700">{shownName}</p>
          <NavLinks label={navLabel} links={links} onNavigate={() => setMenuOpen(false)} />
          {/* On a phone the header has no room for it: Sign out lives here too. */}
          <div className="sm:hidden">
            <SignOutButton />
          </div>
        </Drawer>
      )}
    </MotionProvider>
  );
}

/**
 * The name the frame shows. M10-P2b (issue #100): the shipped UI carries no "demo"; the
 * platform-ops account's name ("MediEase Ops (demo)") shows as "MediEase Ops" without changing
 * the stored record.
 */
export function displayName(person: string): string {
  return person.replace(/\s*\(demo\)\s*$/i, "");
}

function Brand({ compact = false }: { compact?: boolean }) {
  // On a phone the mark alone, so the clinic and role fit on one line.
  return <Logo compact={compact} />;
}

/** The sections, with the one being shown marked as current (a link state, not a colour only). */
function NavLinks({
  label,
  links,
  onNavigate,
}: {
  label: string;
  links: readonly ShellLink[];
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  // Consecutive links of one group share a heading (Hick's law: five short lists, not fifteen
  // links). The order is the workspace's own; grouping never moves a link.
  const groups: { readonly name: string | undefined; readonly items: ShellLink[] }[] = [];
  for (const item of links) {
    const last = groups.at(-1);
    if (last !== undefined && last.name === item.group) last.items.push(item);
    else groups.push({ name: item.group, items: [item] });
  }
  const headingId = useId();
  return (
    <nav aria-label={label} className="px-3 pb-4">
      <ul className="space-y-3">
        {groups.map((group, g) => (
          <li key={`${group.name ?? ""}-${g}`}>
            {group.name !== undefined && groups.length > 1 && (
              <p id={`${headingId}-${g}`} className="nav-group-heading px-3 pb-1 text-xs font-semibold text-slate-600">
                {group.name}
              </p>
            )}
            <ul className="space-y-0.5" aria-labelledby={group.name !== undefined && groups.length > 1 ? `${headingId}-${g}` : undefined}>
              {group.items.map((item) => (
                <NavLink key={item.href} item={item} pathname={pathname} {...(onNavigate === undefined ? {} : { onNavigate })} />
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function NavLink({ item, pathname, onNavigate }: { item: ShellLink; pathname: string; onNavigate?: () => void }) {
  const current =
    pathname === item.href ||
    (item.exact !== true && pathname.startsWith(`${item.href}/`)) ||
    item.match?.some((href) => pathname === href || pathname.startsWith(`${href}/`)) === true;
  const Icon = item.icon;
  return (
    <li>
      <Link
        href={item.href}
        {...(onNavigate === undefined ? {} : { onClick: onNavigate })}
        aria-current={current ? "page" : undefined}
        // M10-P2b: the name the collapsed rail's bubble shows (RailTooltip.tsx).
        data-label={item.label}
        className={cx(
          "nav-link relative flex min-h-9 items-center gap-3 rounded-lg px-3 py-1.5 font-medium transition-colors duration-200 ease-brand motion-reduce:transition-none",
          current ? "bg-brand-50 text-brand-900 ring-1 ring-inset ring-brand-200" : "text-slate-700 hover:bg-slate-100 hover:text-slate-900",
        )}
      >
        {Icon !== undefined && (
          <Icon aria-hidden="true" className={cx("size-[1.125rem] shrink-0", current ? "text-brand-700" : "text-slate-500")} />
        )}
        <span className="nav-label min-w-0 flex-1 truncate">
          {/* M10-P5c: each word whole, so a label that wraps (clinic.css) breaks between words,
              never after a word's hyphen ("Follow-" / "ups"). The spaces keep the name intact. */}
          {item.label.split(" ").map((word, i) => (
            <Fragment key={i}>
              {i > 0 && " "}
              <span className="nav-word">{word}</span>
            </Fragment>
          ))}
        </span>
        {item.badge !== undefined && item.badge > 0 && (
          <>
            <span className="sr-only">{`, ${item.badgeText ?? item.badge} ${item.badgeLabel ?? "waiting"}`}</span>
            {/* The visible count, after the label in the same line; the words above name it. */}
            <span
              aria-hidden="true"
              data-tone={item.badgeTone}
              // M10-P5c: words, not a count ("₹1.4k"): a dot on the collapsed rail (sidebar.css).
              data-kind={item.badgeText === undefined ? undefined : "text"}
              className="nav-badge shrink-0 rounded-full bg-amber-100 px-2 text-sm font-semibold tabular-nums text-amber-950 ring-1 ring-inset ring-amber-300"
            >
              {item.badgeText ?? (item.badge > 99 ? "99+" : item.badge)}
            </span>
          </>
        )}
      </Link>
    </li>
  );
}

/** A small pill naming the role or the console ("Owner", "Ops console"). */
export function RolePill({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span className={cx("shrink-0 whitespace-nowrap rounded-full bg-brand-50 px-2.5 py-0.5 text-sm font-medium text-brand-900 ring-1 ring-inset ring-brand-200", className)}>
      {children}
    </span>
  );
}
