import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AuthHighlights, SLIDE_MS } from "./AuthHighlights";

/** The panel is shown from 768 px; `calm` is `prefers-reduced-motion: reduce`. */
function media({ wide = true, calm = false }: { wide?: boolean; calm?: boolean } = {}) {
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({
      matches: query.includes("min-width") ? wide : query.includes("reduced-motion") ? calm : false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
}

const title = () => document.querySelector(".me-hl-title")?.textContent;
const images = () => Array.from(document.querySelectorAll("img"));

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("sign-in highlights (M10-P3, issue #104)", () => {
  it("opens on MediEase, with only that slide's drawing in the page, loaded lazily", () => {
    media();
    render(<AuthHighlights />);

    expect(title()).toBe("MediEase");
    expect(images()).toHaveLength(1);
    expect(images()[0]?.getAttribute("src")).toBe("/brand/sign-in/mediease.webp");
    expect(images()[0]?.getAttribute("loading")).toBe("lazy");
    expect(screen.getByRole("button", { name: "Show highlight 1 of 4" })).toHaveAttribute("aria-current", "true");
  });

  it("moves by the arrows, the dots and the keyboard, wrapping at both ends", () => {
    media();
    render(<AuthHighlights />);

    fireEvent.click(screen.getByRole("button", { name: "Next highlight" }));
    expect(title()).toBe("Appointments and the queue");
    expect(images()[0]?.getAttribute("src")).toBe("/brand/sign-in/queue.webp");

    fireEvent.click(screen.getByRole("button", { name: "Show highlight 4 of 4" }));
    expect(title()).toBe("Reminders and follow-ups");
    fireEvent.click(screen.getByRole("button", { name: "Next highlight" }));
    expect(title()).toBe("MediEase");
    fireEvent.click(screen.getByRole("button", { name: "Previous highlight" }));
    expect(title()).toBe("Reminders and follow-ups");

    fireEvent.keyDown(screen.getByRole("region", { name: "Highlights" }), { key: "ArrowRight" });
    expect(title()).toBe("MediEase");
  });

  it("moves on by itself every 5.5 s, and stops when paused (WCAG 2.2.2)", () => {
    vi.useFakeTimers();
    media();
    render(<AuthHighlights />);

    act(() => vi.advanceTimersByTime(SLIDE_MS));
    expect(title()).toBe("Appointments and the queue");

    fireEvent.click(screen.getByRole("button", { name: "Pause auto-slide" }));
    expect(screen.getByRole("button", { name: "Resume auto-slide" })).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(SLIDE_MS * 3));
    expect(title()).toBe("Appointments and the queue");
  });

  it("holds still while pointed at", () => {
    vi.useFakeTimers();
    media();
    render(<AuthHighlights />);

    fireEvent.mouseEnter(screen.getByRole("region", { name: "Highlights" }));
    act(() => vi.advanceTimersByTime(SLIDE_MS * 2));
    expect(title()).toBe("MediEase");
  });

  it.each([
    ["the system asks for less motion", { calm: true }],
    ["the panel is hidden (a phone)", { wide: false }],
  ])("never moves by itself when %s", (_, options) => {
    vi.useFakeTimers();
    media(options);
    render(<AuthHighlights />);

    act(() => vi.advanceTimersByTime(SLIDE_MS * 2));
    expect(title()).toBe("MediEase");
  });

  it("speaks Hindi on the patient pages", () => {
    media();
    render(<AuthHighlights language="hi" />);

    fireEvent.click(screen.getByRole("button", { name: "अगली झलक" }));
    expect(title()).toBe("अपॉइंटमेंट और कतार");
  });
});
