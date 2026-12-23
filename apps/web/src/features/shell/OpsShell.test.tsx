import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SessionProvider } from "@/features/auth/SessionProvider";
import { ops, person } from "@/features/auth/testing";
import { resetRefreshState } from "@/lib/auth/refresh";
import { json, mockApi, noContent } from "@/test/api";
import { navigation, resetNavigation } from "@/test/navigation";

import { initials, opsRoleLine } from "./OpsProfile";
import { OpsShell } from "./OpsShell";

vi.mock("next/navigation", async () => (await import("@/test/navigation")).nextNavigationMock);

beforeEach(() => {
  resetNavigation();
  navigation.pathname = "/ops";
  resetRefreshState();
  document.cookie = "me_csrf=csrf-token; path=/";
});

afterEach(() => {
  document.cookie = "me_csrf=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT";
});

const reviewer = () => person([], { full_name: "Sample Reviewer", is_platform_ops: true, ops_roles: ["OPS_REVIEWER"] });

async function renderOps() {
  render(
    <SessionProvider>
      <OpsShell>
        <p>console page</p>
      </OpsShell>
    </SessionProvider>,
  );
  await screen.findByText("console page");
  const nav = screen.getByRole("navigation", { name: "Ops" });
  const footer = document.querySelector<HTMLElement>(".sidebar-foot");
  if (footer === null) throw new Error("no sidebar footer");
  return { nav, footer };
}

const linkNames = (nav: HTMLElement) => within(nav).getAllByRole("link").map((link) => link.textContent);

describe("ops console frame (M10-P2c, issue #102)", () => {
  it("groups the links as Clinics, Telemetry and Settings, and the home link says Clinics (D1)", async () => {
    mockApi({ "GET /api/v1/me": () => json(200, ops()) });

    const { nav } = await renderOps();

    expect(within(nav).getByText("Clinics", { selector: "p" })).toBeInTheDocument();
    expect(within(nav).getByText("Telemetry", { selector: "p" })).toBeInTheDocument();
    expect(within(nav).getByText("Settings", { selector: "p" })).toBeInTheDocument();
    expect(linkNames(nav)).toEqual(["Clinics", "Applications", "Clinic usage", "Messaging costs", "Appearance"]);
    expect(within(nav).getByRole("link", { name: "Clinics" })).toHaveAttribute("aria-current", "page");
  });

  it("a reviewer sees only what the role opens, with no empty group heading", async () => {
    mockApi({ "GET /api/v1/me": () => json(200, reviewer()) });

    const { nav, footer } = await renderOps();

    expect(linkNames(nav)).toEqual(["Clinics", "Applications", "Appearance"]);
    expect(within(nav).queryByText("Telemetry")).not.toBeInTheDocument();
    expect(within(footer).getByText("Reviewer")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Create clinic" })).not.toBeInTheDocument();
  });

  it("the sidebar foot says who is signed in, with the ops roles (D2), and signs out", async () => {
    const signOut = vi.fn(() => noContent());
    mockApi({ "GET /api/v1/me": () => json(200, ops()), "POST /api/v1/auth/sign-out": signOut });

    const { footer } = await renderOps();

    expect(within(footer).getByText("SO")).toHaveAttribute("aria-hidden", "true");
    expect(within(footer).getByText("Sample Ops")).toBeInTheDocument();
    expect(within(footer).getByText("Ops admin · Reviewer")).toBeInTheDocument();
    // The full button shows on the open sidebar, the icon on the collapsed rail (sidebar.css).
    const buttons = within(footer).getAllByRole("button", { name: "Sign out" });
    expect(buttons).toHaveLength(2);
    fireEvent.click(buttons[0] as HTMLElement);
    await waitFor(() => expect(signOut).toHaveBeenCalledTimes(1));
  });

  it("an ops admin has Create clinic in the header (D3), except on that page", async () => {
    mockApi({ "GET /api/v1/me": () => json(200, ops()) });

    await renderOps();
    const header = screen.getByRole("banner");
    expect(within(header).getByRole("link", { name: "Create clinic" })).toHaveAttribute("href", "/ops/clinics/new");
  });

  it("Create clinic is not repeated on the Create clinic page", async () => {
    navigation.pathname = "/ops/clinics/new";
    mockApi({ "GET /api/v1/me": () => json(200, ops()) });

    await renderOps();
    expect(within(screen.getByRole("banner")).queryByRole("link", { name: "Create clinic" })).not.toBeInTheDocument();
  });
});

describe("ops profile helpers (M10-P2c)", () => {
  it("names the roles, in order, and falls back to Ops", () => {
    expect(opsRoleLine(["OPS_ADMIN", "OPS_REVIEWER"])).toBe("Ops admin · Reviewer");
    expect(opsRoleLine(["OPS_REVIEWER"])).toBe("Reviewer");
    expect(opsRoleLine([])).toBe("Ops");
  });

  it("takes the initials of the first two words", () => {
    expect(initials("MediEase Ops")).toBe("MO");
    expect(initials("  Sample  Ops  Person ")).toBe("SO");
    expect(initials("Asha")).toBe("A");
    expect(initials("")).toBe("?");
  });
});
