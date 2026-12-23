import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  applyDark,
  readThemePref,
  resolveDark,
  setThemePref,
  THEME_KEY,
  THEME_SCRIPT,
} from "@/lib/theme/theme";

import { AppearancePage } from "./AppearancePage";
import { ThemeToggle } from "./ThemeToggle";

function setSystemDark(matches: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

describe("theme preference (M10-P2a, issue #98)", () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.classList.remove("dark");
    setSystemDark(false);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("resolveDark: explicit wins, system follows the device", () => {
    expect(resolveDark("dark", false)).toBe(true);
    expect(resolveDark("light", true)).toBe(false);
    expect(resolveDark("system", true)).toBe(true);
    expect(resolveDark("system", false)).toBe(false);
  });

  it("defaults to system when nothing is stored or the value is junk", () => {
    expect(readThemePref()).toBe("system");
    localStorage.setItem(THEME_KEY, "banana");
    expect(readThemePref()).toBe("system");
  });

  it("setThemePref stores the choice and toggles the html class", () => {
    setThemePref("dark");
    expect(localStorage.getItem(THEME_KEY)).toBe("dark");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    setThemePref("light");
    expect(document.documentElement.classList.contains("dark")).toBe(false);
  });

  it("the no-flash script matches the resolver: dark pref adds the class before paint", () => {
    localStorage.setItem(THEME_KEY, "dark");
    // The inline script is plain ES5 run against the real document; eval it as the browser would.
    (0, eval)(THEME_SCRIPT);
    expect(document.documentElement.classList.contains("dark")).toBe(true);
  });

  it("the no-flash script honours system dark", () => {
    setSystemDark(true);
    (0, eval)(THEME_SCRIPT);
    expect(document.documentElement.classList.contains("dark")).toBe(true);
  });

  it("applyDark is a plain class toggle", () => {
    applyDark(true);
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    applyDark(false);
    expect(document.documentElement.classList.contains("dark")).toBe(false);
  });
});

describe("the header toggle and the Appearance page", () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.classList.remove("dark");
    setSystemDark(false);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("the toggle flips the theme and renames itself", () => {
    render(<ThemeToggle />);
    const button = screen.getByRole("button", { name: "Switch to dark mode" });
    fireEvent.click(button);
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(screen.getByRole("button", { name: "Switch to light mode" })).toBeInTheDocument();
  });

  it("the Appearance page offers all three choices and marks the current one", () => {
    setThemePref("dark");
    render(<AppearancePage />);
    expect(screen.getByRole("radio", { name: /Dark/ })).toBeChecked();
    fireEvent.click(screen.getByRole("radio", { name: /System/ }));
    expect(localStorage.getItem(THEME_KEY)).toBe("system");
  });
});
