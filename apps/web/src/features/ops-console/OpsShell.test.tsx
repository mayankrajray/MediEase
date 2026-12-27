import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SessionProvider } from "@/features/auth/SessionProvider";
import { ops, person } from "@/features/auth/testing";
import { resetRefreshState } from "@/lib/auth/refresh";
import { json, mockApi, noContent, type Route } from "@/test/api";
import { navigation, push, resetNavigation } from "@/test/navigation";

import { updatedLabel, useOpsData } from "./OpsData";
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

const GENERATED = "2026-12-22T14:32:00Z"; // 20:02 in India
const reviewer = () => person([], { full_name: "Sample Reviewer", is_platform_ops: true, ops_roles: ["OPS_REVIEWER"] });
const clinics = (n: number) => ({ items: Array.from({ length: n }, (_, i) => ({ id: `c${i}` })) });
const usage = { generated_at: GENERATED, weeks: [], summary: { clinics: 0, active_clinics: 0, totals: {} }, clinics: [] };
const waiting = (n: number) => ({ items: Array.from({ length: n }, (_, i) => ({ id: `a${i}` })) });

function routes(me: unknown, extra: Record<string, Route> = {}) {
  mockApi({
    "GET /api/v1/me": () => json(200, me),
    "GET /api/v1/ops/clinics": () => json(200, clinics(4)),
    "GET /api/v1/ops/clinic-usage": () => json(200, usage),
    "GET /api/v1/ops/applications": () => json(200, waiting(2)),
    ...extra,
  });
}

/** Shows what the header search holds, as the Clinics screen will read it. */
function QueryProbe() {
  const { query } = useOpsData();
  return <p data-testid="query">{query}</p>;
}

async function renderOps() {
  render(
    <SessionProvider>
      <OpsShell>
        <p>console page</p>
        <QueryProbe />
      </OpsShell>
    </SessionProvider>,
  );
  await screen.findByText("console page");
  const nav = screen.getByRole("navigation", { name: "Ops" });
  const footer = document.querySelector<HTMLElement>(".sidebar-foot");
  if (footer === null) throw new Error("no sidebar footer");
  return { nav, footer };
}

const labels = (nav: HTMLElement) => [...nav.querySelectorAll(".nav-label")].map((label) => label.textContent);

describe("ops console frame (M10-P2c, issue #102)", () => {
  it("groups the nav as drawn, with the clinics and waiting counts as badges", async () => {
    routes(ops());

    const { nav } = await renderOps();

    for (const group of ["Clinics", "Telemetry", "Billing", "Settings"]) {
      expect(within(nav).getByText(group, { selector: "p" })).toBeInTheDocument();
    }
    expect(labels(nav)).toEqual(["Clinics", "Applications", "Clinic usage", "Messaging costs", "Invoices", "Appearance"]);
    expect(within(nav).getByRole("link", { name: "Clinics" })).toHaveAttribute("aria-current", "page");
    await waitFor(() => expect(within(nav).getByRole("link", { name: /^Clinics, 4 clinics$/ })).toBeInTheDocument());
    expect(within(nav).getByRole("link", { name: /^Applications, 2 waiting$/ })).toBeInTheDocument();
  });

  it("a reviewer sees only what the role opens: no clinic search, no Create clinic, no Telemetry", async () => {
    const calls: string[] = [];
    routes(reviewer(), {
      "GET /api/v1/ops/clinics": (call) => {
        calls.push(call.path);
        return json(403, {});
      },
    });

    const { nav, footer } = await renderOps();

    expect(labels(nav)).toEqual(["Clinics", "Applications", "Appearance"]);
    expect(within(nav).queryByText("Telemetry")).not.toBeInTheDocument();
    // M8-P6: invoices are OPS_ADMIN only.
    expect(within(nav).queryByText("Billing")).not.toBeInTheDocument();
    expect(within(footer).getByText("Reviewer")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Create clinic" })).not.toBeInTheDocument();
    expect(screen.queryByRole("searchbox", { name: "Jump to clinic" })).not.toBeInTheDocument();
    expect(calls).toEqual([]); // the frame never asks for what the role cannot read
  });

  it("the sidebar foot: initials, name, ops roles (D2), when the figures were made, and Sign out", async () => {
    const signOut = vi.fn(() => noContent());
    routes(ops(), { "POST /api/v1/auth/sign-out": signOut });

    const { footer } = await renderOps();

    expect(within(footer).getByText("SO")).toHaveAttribute("aria-hidden", "true");
    expect(within(footer).getByText("Sample Ops")).toBeInTheDocument();
    expect(within(footer).getByText("Ops admin · Reviewer")).toBeInTheDocument();
    expect(await within(footer).findByText("Updated 22 Dec 2026, 20:02 IST")).toBeInTheDocument();
    // The full button shows on the open sidebar, the icon on the collapsed rail (ops.css).
    const buttons = within(footer).getAllByRole("button", { name: "Sign out" });
    expect(buttons).toHaveLength(2);
    fireEvent.click(buttons[0] as HTMLElement);
    await waitFor(() => expect(signOut).toHaveBeenCalledTimes(1));
  });

  it("the header: MediEase Platform, the Ops console pill and Create clinic (D3)", async () => {
    routes(ops());

    await renderOps();
    const header = screen.getByRole("banner");
    expect(within(header).getByText("MediEase Platform")).toBeInTheDocument();
    expect(within(header).getByText("Ops console")).toBeInTheDocument();
    expect(within(header).getByRole("link", { name: "Create clinic" })).toHaveAttribute("href", "/ops/clinics/new");
  });

  it("Create clinic stays in the header on its own page, as the mockup draws it", async () => {
    navigation.pathname = "/ops/clinics/new";
    routes(ops());

    await renderOps();
    expect(within(screen.getByRole("banner")).getByRole("link", { name: "Create clinic" })).toBeInTheDocument();
  });

  it("the clinic search filters Clinics, and from another screen opens Clinics", async () => {
    navigation.pathname = "/ops/usage";
    routes(ops());

    await renderOps();
    fireEvent.change(screen.getByRole("searchbox", { name: "Jump to clinic" }), { target: { value: "kesar" } });
    expect(screen.getByTestId("query")).toHaveTextContent("kesar");
    expect(push).toHaveBeenCalledWith("/ops");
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

  it("writes when the figures were made in India time", () => {
    expect(updatedLabel(GENERATED)).toBe("22 Dec 2026, 20:02 IST");
  });
});
