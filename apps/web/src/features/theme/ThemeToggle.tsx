"use client";

import { useId } from "react";

import { setThemePref } from "@/lib/theme/theme";

import "./theme-toggle.css";
import { useIsDark } from "./useTheme";

/**
 * M10-P2a (issue #98; mediease_dark_mode_design.md §2-3): the header's icon-only switch between
 * light and dark. The sun morphs into a half-moon (CSS keyed on `html.dark`, so the icon is right
 * from the first paint); the label names what a press does. A press stores an explicit choice;
 * the Appearance page offers "System" as well.
 */
export function ThemeToggle({
  toDark = "Switch to dark mode",
  toLight = "Switch to light mode",
}: {
  /** M10-P4: the patient portal passes its own language. */
  toDark?: string;
  toLight?: string;
} = {}) {
  const dark = useIsDark();
  const mask = `${useId()}-moon`;
  const label = dark ? toLight : toDark;

  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={() => setThemePref(dark ? "light" : "dark")}
      className="grid size-9 shrink-0 place-items-center rounded-lg border border-line bg-surface text-slate-700 transition-colors duration-200 ease-brand hover:border-slate-300 hover:bg-slate-100 hover:text-slate-900"
    >
      <svg className="me-sun-moon size-4.5" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <defs>
          <mask id={mask}>
            <rect x="0" y="0" width="24" height="24" fill="white" />
            <circle className="me-moon-cutout" cx="12" cy="12" r="5.5" fill="black" />
          </mask>
        </defs>
        <circle className="me-sun-core" cx="12" cy="12" r="5.2" mask={`url(#${mask})`} fill="currentColor" />
        <g className="me-sun-rays" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <line x1="12" y1="2.2" x2="12" y2="4.2" />
          <line x1="12" y1="19.8" x2="12" y2="21.8" />
          <line x1="2.2" y1="12" x2="4.2" y2="12" />
          <line x1="19.8" y1="12" x2="21.8" y2="12" />
          <line x1="5.07" y1="5.07" x2="6.49" y2="6.49" />
          <line x1="17.51" y1="17.51" x2="18.93" y2="18.93" />
          <line x1="5.07" y1="18.93" x2="6.49" y2="17.51" />
          <line x1="17.51" y1="6.49" x2="18.93" y2="5.07" />
        </g>
      </svg>
    </button>
  );
}
