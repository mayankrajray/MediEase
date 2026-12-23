import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { applyCollapsed, readCollapsed, SIDEBAR_KEY, SIDEBAR_SCRIPT } from "@/lib/shell/sidebar";

import { RailTooltip, useRail } from "./RailTooltip";
import { SidebarToggle } from "./SidebarToggle";

/** A rail like the shell's: an aside with one link, the rest of it empty space. */
function Rail() {
  const rail = useRail();
  return (
    <>
      <aside data-testid="rail" {...rail.handlers}>
        <a href="/queue" className="nav-link" data-label="Queue">
          <span>Queue</span>
        </a>
      </aside>
      <RailTooltip tip={rail.tip} />
    </>
  );
}

describe("collapsed rail (M10-P2b, issue #100)", () => {
  beforeEach(() => {
    localStorage.clear();
    applyCollapsed(true);
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(min-width: 64rem)" }));
  });
  afterEach(() => {
    applyCollapsed(false);
    vi.unstubAllGlobals();
  });

  it("names a link in a bubble on hover and on focus, and hides it on leave", () => {
    render(<Rail />);
    const link = screen.getByRole("link", { name: "Queue" });
    fireEvent.pointerOver(link);
    expect(screen.getByText("Queue", { selector: "div" })).toHaveAttribute("aria-hidden", "true");
    fireEvent.pointerLeave(screen.getByTestId("rail"));
    expect(screen.queryByText("Queue", { selector: "div" })).toBeNull();
    fireEvent.focus(link);
    expect(screen.getByText("Queue", { selector: "div" })).toBeInTheDocument();
  });

  it("a click on the empty space opens the sidebar; a click on a link does not", () => {
    render(<Rail />);
    fireEvent.click(screen.getByRole("link", { name: "Queue" }));
    expect(document.documentElement.classList.contains("sidebar-collapsed")).toBe(true);
    fireEvent.click(screen.getByTestId("rail"));
    expect(document.documentElement.classList.contains("sidebar-collapsed")).toBe(false);
    expect(localStorage.getItem(SIDEBAR_KEY)).toBe("open");
  });

  it("does nothing while the sidebar is open", () => {
    applyCollapsed(false);
    render(<Rail />);
    fireEvent.pointerOver(screen.getByRole("link", { name: "Queue" }));
    expect(screen.queryByText("Queue", { selector: "div" })).toBeNull();
    fireEvent.click(screen.getByTestId("rail"));
    expect(localStorage.getItem(SIDEBAR_KEY)).toBeNull();
  });
});

describe("sidebar collapse (M10-P2b, issue #100)", () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.classList.remove("sidebar-collapsed");
  });
  afterEach(() => document.documentElement.classList.remove("sidebar-collapsed"));

  it("defaults to open; reads the stored collapsed state", () => {
    expect(readCollapsed()).toBe(false);
    localStorage.setItem(SIDEBAR_KEY, "collapsed");
    expect(readCollapsed()).toBe(true);
  });

  it("applyCollapsed toggles the html class", () => {
    applyCollapsed(true);
    expect(document.documentElement.classList.contains("sidebar-collapsed")).toBe(true);
    applyCollapsed(false);
    expect(document.documentElement.classList.contains("sidebar-collapsed")).toBe(false);
  });

  it("the no-flash script collapses before paint when stored", () => {
    localStorage.setItem(SIDEBAR_KEY, "collapsed");
    (0, eval)(SIDEBAR_SCRIPT);
    expect(document.documentElement.classList.contains("sidebar-collapsed")).toBe(true);
  });

  it("Hide collapses and stores it; the rail's Show opens it again", () => {
    render(<SidebarToggle />);
    fireEvent.click(screen.getByRole("button", { name: "Hide the sidebar" }));
    expect(localStorage.getItem(SIDEBAR_KEY)).toBe("collapsed");
    expect(document.documentElement.classList.contains("sidebar-collapsed")).toBe(true);

    const show = screen.getByRole("button", { name: "Show the sidebar" });
    expect(show).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(show);
    expect(localStorage.getItem(SIDEBAR_KEY)).toBe("open");
    expect(document.documentElement.classList.contains("sidebar-collapsed")).toBe(false);
  });
});
