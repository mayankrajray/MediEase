"use client";

import { useState } from "react";

import { cx } from "./cx";

/** The sign-in panel's highlights, from the developer's design (29 Nov 2026). */
const SLIDES = [
  {
    title: "Personalised Consultations",
    subtitle: "Connect directly with trusted specialists for tailored medical advice and care plans",
  },
  { title: "MediEase", subtitle: "Empowering Your Health and Wellness Journey with Modern Care" },
  {
    title: "Digital Health Records",
    subtitle: "Access lab results, prescriptions, and visit summaries securely anytime",
  },
  {
    title: "Preventive Wellness",
    subtitle: "Stay proactive with automated checkup reminders and holistic health tracking",
  },
] as const;

/**
 * The title and line under the sign-in drawing, with dots to move between them (AuthFrame). It
 * opens on the second, "MediEase". The text is announced politely when a dot is chosen. Each dot
 * is a 24 px target (WCAG 2.2) around a 6 px mark; the current one is a wider pill.
 */
export function AuthHighlights() {
  const [current, setCurrent] = useState(1);
  const slide = SLIDES[current] ?? SLIDES[1];
  return (
    <>
      <div aria-live="polite" className="flex min-h-[86px] flex-col items-center">
        <div key={current} className="flex flex-col items-center motion-safe:animate-[me-toast-in_350ms_var(--ease-brand)]">
          <p className="mb-2.5 text-[26px] font-bold leading-tight tracking-[-0.02em] text-[#1e293b]">{slide.title}</p>
          <p className="max-w-[300px] text-sm leading-[1.6] text-[#475569]">{slide.subtitle}</p>
        </div>
      </div>
      <div className="mt-6 flex items-center justify-center" role="group" aria-label="Highlights">
        {SLIDES.map((s, i) => (
          <button
            key={s.title}
            type="button"
            aria-label={`Show highlight ${i + 1} of ${SLIDES.length}`}
            aria-current={i === current ? "true" : undefined}
            onClick={() => setCurrent(i)}
            className="group grid h-6 min-w-6 cursor-pointer place-items-center px-1"
          >
            <span
              aria-hidden="true"
              className={cx(
                "block h-1.5 rounded-full transition-all duration-300 motion-reduce:transition-none",
                i === current ? "w-[18px] bg-[#64748b]" : "w-1.5 bg-[#cbd5e1] group-hover:bg-[#94a3b8]",
              )}
            />
          </button>
        ))}
      </div>
    </>
  );
}
