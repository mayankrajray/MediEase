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
    // A nav link, or the profile footer's name and Sign out (M10-P2c), names itself in `data-label`.
    const link = target instanceof Element ? target.closest<HTMLElement>("[data-label]") : null;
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
    <div aria-hidden="true" style={{ top: tip.top, left: tip.left }} className="rail-tip">
      {tip.label}
    </div>
  );
}
