import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { applyCollapsed, readCollapsed, SIDEBAR_KEY, SIDEBAR_SCRIPT } from "@/lib/shell/sidebar";

import { SidebarToggle } from "./SidebarToggle";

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

  it("the toggle hides the sidebar, stores it, and renames itself", () => {
    render(<SidebarToggle />);
    fireEvent.click(screen.getByRole("button", { name: "Hide the sidebar" }));
    expect(localStorage.getItem(SIDEBAR_KEY)).toBe("collapsed");
    expect(document.documentElement.classList.contains("sidebar-collapsed")).toBe(true);
    const show = screen.getByRole("button", { name: "Show the sidebar" });
    expect(show).toHaveAttribute("aria-expanded", "false");
  });
});
