"use client";

import { useEffect } from "react";

/**
 * The landing page's motion (M7c-P7, M1; DESIGN.md §4, landing-page-design B7 and B11), in a few
 * hundred bytes and no animation library, so the page stays inside its 200 KB budget.
 *
 * - `[data-reveal]` sections rise 32 px and fade in once, as they enter the viewport
 *   (IntersectionObserver). Only sections still below the fold are hidden first, so nothing on
 *   the first screen ever flashes, and without JavaScript everything is simply visible.
 * - `[data-words]` (the tagline): each word turns from the muted tone to full text colour as it
 *   crosses a line 60% down the viewport, read in order (one scroll listener throttled by
 *   requestAnimationFrame). The muted tone is slate-400 (3.4:1, AA for large text).
 *
 * With "reduce motion" nothing moves and every word is at full colour.
 */
export function LandingMotion() {
  // The phone menu (a <details> in the header) closes when one of its links is chosen, so the
  // page scrolls to that section with the menu out of the way, and on Escape, like other menus.
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      const link = event.target instanceof Element ? event.target.closest(".me-menu-panel a") : null;
      link?.closest("details")?.removeAttribute("open");
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      const menu = document.querySelector<HTMLDetailsElement>(".me-landing-nav details[open]");
      if (menu === null) return;
      menu.removeAttribute("open");
      menu.querySelector("summary")?.focus();
    };
    document.addEventListener("click", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("click", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  // The bar is anchored (a hairline and a soft shadow, landing-theme.css) once the page has
  // scrolled; at the very top it sits flat on the hero. Not motion, so it runs with "reduce
  // motion" too (only the fade is dropped there).
  useEffect(() => {
    const nav = document.querySelector<HTMLElement>(".me-landing-nav");
    if (nav === null) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      nav.setAttribute("data-scrolled", window.scrollY > 4 ? "true" : "false");
    };
    const onScroll = () => {
      if (frame === 0) frame = window.requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (frame !== 0) window.cancelAnimationFrame(frame);
      nav.removeAttribute("data-scrolled");
    };
  }, []);

  useEffect(() => {
    const reduce = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce || typeof IntersectionObserver === "undefined") return;

    const sections = Array.from(document.querySelectorAll<HTMLElement>("[data-reveal]"));
    const below = sections.filter((el) => el.getBoundingClientRect().top > window.innerHeight * 0.9);
    below.forEach((el) => el.setAttribute("data-reveal", "pending"));
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.setAttribute("data-reveal", "shown");
            observer.unobserve(entry.target);
          }
        }
      },
      { rootMargin: "0px 0px -10% 0px" },
    );
    below.forEach((el) => observer.observe(el));

    const words = Array.from(document.querySelectorAll<HTMLElement>("[data-words] [data-word]"));
    words.forEach((w) => w.setAttribute("data-word", "muted"));
    let frame = 0;
    const paint = () => {
      frame = 0;
      const line = window.innerHeight * 0.6;
      for (const w of words) {
        w.setAttribute("data-word", w.getBoundingClientRect().top < line ? "on" : "muted");
      }
    };
    const onScroll = () => {
      if (frame === 0) frame = window.requestAnimationFrame(paint);
    };
    paint();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", onScroll);
      if (frame !== 0) window.cancelAnimationFrame(frame);
    };
  }, []);
  return null;
}
