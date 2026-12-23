"use client";

import { useState, type FocusEvent, type MouseEvent, type PointerEvent } from "react";

import { setCollapsed } from "@/lib/shell/sidebar";

/**
 * M10-P2b (issue #100): the collapsed sidebar rail's behaviour (desktop, from `lg` up).
 *
 * - Pointing at, or tabbing to, a link shows its name in a bubble to the right of the rail. The
 *   bubble is `position: fixed`, so the rail's scrolling and narrow width never clip it. It is
 *   visual only: each link keeps its full name for screen readers.
 * - A click on the rail's empty space opens the sidebar, like the emblem button above it
 *   (`sidebar.css` gives that space the left-right resize cursor). The emblem button stays the
 *   keyboard way to open it.
 *
 * Nothing happens while the sidebar is open or below `lg`.
 */
interface Tip {
  readonly label: string;
  readonly top: number;
  readonly left: number;
}

function railActive(): boolean {
  return (
    document.documentElement.classList.contains("sidebar-collapsed") &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(min-width: 64rem)").matches
  );
}

export function useRail() {
  const [tip, setTip] = useState<Tip | null>(null);

  const showFor = (target: EventTarget) => {
    const link = target instanceof Element ? target.closest<HTMLElement>(".nav-link") : null;
    if (link === null || !railActive()) {
      setTip(null);
      return;
    }
    const box = link.getBoundingClientRect();
    setTip({ label: link.dataset.label ?? "", top: box.top + box.height / 2, left: box.right + 12 });
  };

  const handlers = {
    onPointerOver: (event: PointerEvent<HTMLElement>) => showFor(event.target),
    onPointerLeave: () => setTip(null),
    onFocus: (event: FocusEvent<HTMLElement>) => showFor(event.target),
    onBlur: () => setTip(null),
    onScroll: () => setTip(null),
    onClick: (event: MouseEvent<HTMLElement>) => {
      setTip(null);
      const onControl = event.target instanceof Element && event.target.closest("a, button") !== null;
      if (!onControl && railActive()) setCollapsed(false);
    },
  };

  return { tip, handlers };
}

export function RailTooltip({ tip }: { tip: Tip | null }) {
  if (tip === null) return null;
  return (
    <div
      aria-hidden="true"
      style={{ top: tip.top, left: tip.left }}
      className="pointer-events-none fixed z-40 -translate-y-1/2 whitespace-nowrap rounded-lg border border-line bg-surface px-2.5 py-1 text-sm font-medium text-slate-900 shadow-pop"
    >
      {/* The bubble's pointer, toward the link: a turned square showing its left two edges. */}
      <span className="absolute -left-[5px] top-1/2 size-2 -translate-y-1/2 rotate-45 border-b border-l border-line bg-surface" />
      {tip.label}
    </div>
  );
}
