"use client";

import { useState } from "react";

/**
 * The sign-in panel's highlights, from the developer's design (29 Nov 2026). Each one names
 * something MediEase does today (PRD: FR-APT and FR-QUE, FR-RX and the patient link, FR-REM);
 * no clinical claims (PRODUCT.md).
 */
const SLIDES = [
  {
    title: "Appointments and the queue",
    subtitle: "Book patients, hand out tokens and watch the day's queue update on every screen in the clinic",
  },
  { title: "MediEase", subtitle: "Empowering Your Health and Wellness Journey with Modern Care" },
  {
    title: "Digital prescriptions",
    subtitle: "Write and print prescriptions; patients open theirs from a secure link or the patient app",
  },
  {
    title: "Reminders and follow-ups",
    subtitle: "Send patients appointment reminders and follow-up messages, so fewer visits are missed",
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
      <div aria-live="polite" className="me-hl flex flex-col items-center">
        <div key={current} className="me-hl-slide flex flex-col items-center">
          <p className="me-hl-title">{slide.title}</p>
          <p className="me-hl-text">{slide.subtitle}</p>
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
            className="me-hl-dot grid cursor-pointer place-items-center"
          >
            <span aria-hidden="true" />
          </button>
        ))}
      </div>
    </>
  );
}
