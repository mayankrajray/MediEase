"use client";

import { ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent, type TouchEvent } from "react";

import type { PortalLanguage } from "@/lib/i18n/portal";

/**
 * The sign-in panel's highlights. Each one names something MediEase does today (PRD: FR-APT and
 * FR-QUE, FR-RX and the patient link, FR-REM); no clinical claims (PRODUCT.md).
 *
 * M10-P3 (issue #104, mediease_unified_signin_redesign.html): a drawing per slide, "MediEase"
 * first (developer, 24 Dec 2026). The drawings are 660 px WebP files of 13-17 KB, and only the
 * current one is in the page; `loading="lazy"` keeps a phone, where the panel is hidden, from
 * fetching it at all (NFR-02).
 */
const SLIDES = [
  { image: "/brand/sign-in/mediease.webp" },
  { image: "/brand/sign-in/queue.webp" },
  { image: "/brand/sign-in/prescriptions.webp" },
  { image: "/brand/sign-in/reminders.webp" },
] as const;

const WORDS = {
  en: {
    slides: [
      { title: "MediEase", text: "Empowering Your Health and Wellness Journey with Modern Care" },
      {
        title: "Appointments and the queue",
        text: "Book patients, hand out tokens and watch the day's queue update on every screen in the clinic",
      },
      {
        title: "Digital prescriptions",
        text: "Write and print prescriptions; patients open theirs from a secure link or the patient app",
      },
      {
        title: "Reminders and follow-ups",
        text: "Send patients appointment reminders and follow-up messages, so fewer visits are missed",
      },
    ],
    region: "Highlights",
    previous: "Previous highlight",
    next: "Next highlight",
    show: (n: number, of: number) => `Show highlight ${n} of ${of}`,
    pause: "Pause auto-slide",
    play: "Resume auto-slide",
  },
  hi: {
    slides: [
      { title: "MediEase", text: "आधुनिक देखभाल के साथ आपके स्वास्थ्य और कल्याण की यात्रा" },
      {
        title: "अपॉइंटमेंट और कतार",
        text: "मरीज़ बुक करें, टोकन दें और क्लिनिक की हर स्क्रीन पर दिन की कतार लाइव देखें",
      },
      {
        title: "डिजिटल प्रिस्क्रिप्शन",
        text: "पर्चे लिखें और प्रिंट करें; मरीज़ इन्हें सुरक्षित लिंक या ऐप से खोल सकते हैं",
      },
      {
        title: "रिमाइंडर और फॉलो-अप",
        text: "अपॉइंटमेंट रिमाइंडर और फॉलो-अप संदेश भेजें ताकि कोई विज़िट न छूटे",
      },
    ],
    region: "झलकियाँ",
    previous: "पिछली झलक",
    next: "अगली झलक",
    show: (n: number, of: number) => `झलक ${n} (${of} में से) दिखाएँ`,
    pause: "अपने-आप बदलना रोकें",
    play: "अपने-आप बदलना फिर चलाएँ",
  },
} as const;

/** The mockup moves on every 5.5 s. */
export const SLIDE_MS = 5500;
const SWIPE_PX = 40;

/**
 * The carousel (AuthFrame). It moves on by itself only while the panel is shown (from 768 px),
 * nobody is pointing at or focused in it, it has not been paused, and the system does not ask
 * for less motion (WCAG 2.2.2: the pause button stops it). The arrows, the dots and the
 * keyboard's left and right arrows (with focus in the carousel) move it by hand. While it moves
 * by itself the text is not announced; when moved by hand it is, politely.
 */
export function AuthHighlights({ language = "en" }: { language?: PortalLanguage }) {
  const w = WORDS[language];
  const [current, setCurrent] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [held, setHeld] = useState(false);
  const [canMove, setCanMove] = useState(false);
  const touchX = useRef<number | null>(null);

  // Only where the panel is shown and motion is welcome; both can change while the page is open.
  // Without matchMedia (an old browser) it stays still and moves by hand only.
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const wide = window.matchMedia("(min-width: 48rem)");
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setCanMove(wide.matches && !calm.matches);
    update();
    wide.addEventListener("change", update);
    calm.addEventListener("change", update);
    return () => {
      wide.removeEventListener("change", update);
      calm.removeEventListener("change", update);
    };
  }, []);

  const moving = playing && !held && canMove;
  useEffect(() => {
    if (!moving) return;
    const timer = setInterval(() => setCurrent((i) => (i + 1) % SLIDES.length), SLIDE_MS);
    return () => clearInterval(timer);
  }, [moving]);

  const go = (index: number) => setCurrent((index + SLIDES.length) % SLIDES.length);
  const slide = SLIDES[current] ?? SLIDES[0];
  const words = w.slides[current] ?? w.slides[0];

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key === "ArrowLeft") go(current - 1);
    else if (event.key === "ArrowRight") go(current + 1);
  }

  function onTouchEnd(event: TouchEvent<HTMLElement>) {
    const start = touchX.current;
    touchX.current = null;
    const end = event.changedTouches[0]?.screenX;
    if (start === null || end === undefined || Math.abs(end - start) <= SWIPE_PX) return;
    go(end < start ? current + 1 : current - 1);
  }

  return (
    <section
      aria-roledescription="carousel"
      aria-label={w.region}
      onKeyDown={onKeyDown}
      onMouseEnter={() => setHeld(true)}
      onMouseLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setHeld(false);
      }}
      onTouchStart={(event) => {
        touchX.current = event.changedTouches[0]?.screenX ?? null;
      }}
      onTouchEnd={onTouchEnd}
      className="me-hl flex w-full flex-col"
    >
      <div className="me-hl-stage relative flex flex-col items-center justify-center">
        <button type="button" aria-label={w.previous} onClick={() => go(current - 1)} className="me-hl-arrow me-hl-prev">
          <ChevronLeft aria-hidden="true" className="size-5" />
        </button>
        <button type="button" aria-label={w.next} onClick={() => go(current + 1)} className="me-hl-arrow me-hl-next">
          <ChevronRight aria-hidden="true" className="size-5" />
        </button>

        <div
          key={current}
          aria-live={moving ? "off" : "polite"}
          className="me-hl-slide flex w-full flex-col items-center text-center"
        >
          <div className="me-hl-art">
            {/* A static, decorative drawing; the title says what the slide is about. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={slide.image} alt="" width={660} height={495} loading="lazy" decoding="async" />
          </div>
          <p className="me-hl-title">{words.title}</p>
          <p className="me-hl-text">{words.text}</p>
        </div>
      </div>

      <div className="me-hl-controls flex items-center justify-center">
        <div className="flex items-center" role="group" aria-label={w.region}>
          {SLIDES.map((s, i) => (
            <button
              key={s.image}
              type="button"
              aria-label={w.show(i + 1, SLIDES.length)}
              aria-current={i === current ? "true" : undefined}
              onClick={() => go(i)}
              className="me-hl-dot grid cursor-pointer place-items-center"
            >
              <span aria-hidden="true" />
            </button>
          ))}
        </div>
        <button
          type="button"
          aria-label={playing ? w.pause : w.play}
          title={playing ? w.pause : w.play}
          onClick={() => setPlaying((p) => !p)}
          className="me-hl-pause grid place-items-center"
        >
          {playing ? <Pause aria-hidden="true" className="size-3" /> : <Play aria-hidden="true" className="size-3" />}
        </button>
      </div>
    </section>
  );
}
