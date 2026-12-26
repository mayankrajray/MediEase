import { render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SessionProvider } from "@/features/auth/SessionProvider";
import { CLINIC_A, membership, person } from "@/features/auth/testing";
import { resetRefreshState } from "@/lib/auth/refresh";
import { json, mockApi } from "@/test/api";
import { resetNavigation } from "@/test/navigation";

import { clinicDay, hubTabs, withBadges } from "./AppShell";
import { EmptyQueue } from "./EmptyQueue";
import { HubTabs } from "./HubTabs";
import type { NavItem } from "./nav";
import type { ShellLink } from "./Shell";
import { shortRupees } from "./useClinicCounts";
import { WorkspaceGuard } from "./WorkspaceGuard";

vi.mock("next/navigation", async () => (await import("@/test/navigation")).nextNavigationMock);

/**
 * M10-P5a (issue #108): the clinic frame every role shares, to the front desk mockup: the header's
 * search and Register patient, the profile card at the sidebar's foot with the clinic's day, and
 * the sidebar's badges from GET /clinic/counts.
 */

const desk = membership(CLINIC_A, "Alpha Clinic", "FRONT_DESK", {
  permissions: ["CLINIC_VIEW", "APPOINTMENTS_MANAGE", "PATIENTS_MANAGE", "REMINDERS_SCHEDULE", "BILLING_MANAGE", "COLLECTION_VIEW"],
});
const COUNTS = { queue_remaining: 7, booking_requests_open: 2, follow_ups_due: 4, dues_paise: 412_000 };

function renderFrame(counts: Record<string, unknown> = COUNTS) {
  const api = mockApi({
    "GET /api/v1/me": () => json(200, person([desk])),
    "GET /api/v1/clinic": () =>
      json(200, { id: CLINIC_A, name: "Alpha Clinic", timezone: "Asia/Kolkata", slug: "x", status: "ACTIVE", specialties: [] }),
    "GET /api/v1/clinic/counts": () => json(200, counts),
  });
  render(
    <SessionProvider>
      <WorkspaceGuard>
        <EmptyQueue />
      </WorkspaceGuard>
    </SessionProvider>,
  );
  return api;
}

beforeEach(() => {
  resetNavigation();
  resetRefreshState();
  window.history.replaceState(null, "", "/today");
  document.cookie = "me_csrf=csrf-token; path=/";
});

afterEach(() => {
  document.cookie = "me_csrf=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT";
  window.localStorage.clear();
});

describe("the clinic frame (M10-P5a)", () => {
  it("D3: the sidebar's badges come from the counts, each named for screen readers", async () => {
    const api = renderFrame();
    const nav = await screen.findByRole("navigation", { name: "Main" });

    expect(await within(nav).findByRole("link", { name: "Queue, 7 still to see" })).toHaveAttribute("href", "/queue");
    expect(within(nav).getByRole("link", { name: "Booking requests, 2 open" })).toBeInTheDocument();
    expect(within(nav).getByRole("link", { name: "Follow-ups, 4 due" })).toBeInTheDocument();
    expect(within(nav).getByRole("link", { name: "Dues, ₹4.1k owed" })).toBeInTheDocument();
    expect(within(nav).getByText("₹4.1k")).toHaveAttribute("aria-hidden", "true");
    expect(api.count("GET /api/v1/clinic/counts")).toBeGreaterThan(0);
  });

  it("D2: the header has the clinic, the role, the search and Register patient", async () => {
    renderFrame();
    const header = await screen.findByRole("banner");

    expect(within(header).getByText("Alpha Clinic")).toBeInTheDocument();
    expect(within(header).getByText("Front desk")).toBeInTheDocument();
    expect(await within(header).findByRole("combobox", { name: "Find a patient" })).toHaveAttribute(
      "placeholder",
      "Find a patient: phone, code or name…",
    );
    expect(within(header).getByRole("button", { name: "Register patient" })).toBeInTheDocument();
  });

  it("D2: the sidebar's foot is the profile card with the clinic's day and time zone", async () => {
    renderFrame();
    const aside = (await screen.findByRole("navigation", { name: "Main" })).closest("aside") as HTMLElement;
    const foot = aside.querySelector(".sidebar-foot") as HTMLElement;

    expect(within(foot).getByText("SP")).toHaveAttribute("aria-hidden", "true");
    expect(within(foot).getByText("Sample Person")).toBeInTheDocument();
    expect(within(foot).getByText("Front desk · Alpha Clinic")).toBeInTheDocument();
    expect(await within(foot).findByText(/ · Asia\/Kolkata$/)).toBeInTheDocument();
    // The full button on the open sidebar, the icon on the collapsed rail (sidebar.css).
    expect(within(foot).getAllByRole("button", { name: "Sign out" })).toHaveLength(2);
  });

  it("no badge at zero, and none for what the role cannot see (null)", async () => {
    renderFrame({ queue_remaining: 0, booking_requests_open: null, follow_ups_due: 0, dues_paise: null });
    const nav = await screen.findByRole("navigation", { name: "Main" });

    expect(await within(nav).findByRole("link", { name: "Queue" })).toBeInTheDocument();
    expect(within(nav).getByRole("link", { name: "Booking requests" })).toBeInTheDocument();
    expect(within(nav).getByRole("link", { name: "Dues" })).toBeInTheDocument();
  });
});

describe("the frame's helpers", () => {
  it("rounds the Dues badge as the mockup does", () => {
    expect([85_000, 400_000, 412_000, 1_234_500, 12_000_000, 0].map(shortRupees)).toEqual([
      "₹850",
      "₹4k",
      "₹4.1k",
      "₹12k",
      "₹1.2L",
      "₹0",
    ]);
  });

  it("puts each count on its own link and leaves the others alone", () => {
    const links: ShellLink[] = [
      { href: "/today", label: "Today" },
      { href: "/queue", label: "My queue" },
      { href: "/follow-ups", label: "My follow-ups" },
    ];
    expect(withBadges(links, undefined)).toBe(links);
    expect(withBadges(links, { queue_remaining: 2, booking_requests_open: null, follow_ups_due: 1, dues_paise: null })).toEqual([
      { href: "/today", label: "Today" },
      { href: "/queue", label: "My queue", badge: 2, badgeLabel: "still to see" },
      { href: "/follow-ups", label: "My follow-ups", badge: 1, badgeLabel: "due", badgeTone: "brand" },
    ]);
  });

  it("M10-P5c: a hub is current on any of its tabs; Billing badges the dues; tabs carry their counts", () => {
    const hubs: NavItem[] = [
      { href: "/queue", label: "Queue & Requests", tabs: [{ href: "/queue", label: "Queue" }, { href: "/booking-requests", label: "Booking requests" }] },
      { href: "/bills", label: "Billing", tabs: [{ href: "/bills", label: "Bills" }, { href: "/dues", label: "Dues" }] },
    ];
    const counts = { queue_remaining: 3, booking_requests_open: 2, follow_ups_due: 0, dues_paise: 412_000 };
    expect(withBadges(hubs, undefined).map((l) => l.match)).toEqual([["/queue", "/booking-requests"], ["/bills", "/dues"]]);
    const [queue, billing] = withBadges(hubs, counts);
    expect([queue?.badge, queue?.badgeLabel]).toEqual([3, "still to see"]);
    expect([billing?.badgeText, billing?.badgeLabel]).toEqual(["₹4.1k", "owed"]);
    expect(hubTabs(hubs[0]?.tabs ?? [], counts)).toEqual([
      { href: "/queue", label: "Queue" },
      { href: "/booking-requests", label: "Booking requests", count: "2" },
    ]);
    expect(hubTabs(hubs[1]?.tabs ?? [], counts)[1]).toEqual({ href: "/dues", label: "Dues", count: "₹4,120" });
    // Still loading: no number rather than a wrong one.
    expect(hubTabs(hubs[0]?.tabs ?? [], undefined)[1]).toEqual({ href: "/booking-requests", label: "Booking requests" });
  });

  it("M10-P5c: the hub's tabs mark the page shown", () => {
    render(
      <HubTabs
        label="Clinic & Team"
        pathname="/settings/audit"
        tabs={[
          { href: "/team", label: "Team" },
          { href: "/settings/audit", label: "Audit log" },
        ]}
      />,
    );
    const tabs = screen.getByRole("navigation", { name: "Clinic & Team" });
    expect(within(tabs).getByRole("link", { name: "Audit log" })).toHaveAttribute("aria-current", "page");
    expect(within(tabs).getByRole("link", { name: "Team" })).not.toHaveAttribute("aria-current");
  });

  it("names the clinic's own day, in its time zone", () => {
    // 20:00 UTC on 24 Dec is already 25 Dec in Kolkata.
    expect(clinicDay("Asia/Kolkata", new Date("2026-12-24T20:00:00Z"))).toBe("Fri, 25 Dec 2026 · Asia/Kolkata");
  });
});
