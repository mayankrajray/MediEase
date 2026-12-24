import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SessionProvider } from "@/features/auth/SessionProvider";
import { ops } from "@/features/auth/testing";
import { resetRefreshState } from "@/lib/auth/refresh";
import { json, mockApi } from "@/test/api";
import { navigation, resetNavigation } from "@/test/navigation";

import { OpsShell } from "../OpsShell";
import { chartSeries, peakWeek, UsageScreen } from "./UsageScreen";
import { niceMax } from "./VisitsChart";

vi.mock("next/navigation", async () => (await import("@/test/navigation")).nextNavigationMock);

beforeEach(() => {
  resetNavigation();
  navigation.pathname = "/ops/usage";
  navigation.search = "?clinic=c2";
  resetRefreshState();
  document.cookie = "me_csrf=csrf-token; path=/";
});

afterEach(() => {
  document.cookie = "me_csrf=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT";
});

const WEEKS = ["2026-11-30", "2026-12-07", "2026-12-14", "2026-12-21"];
const counts = (visits: number) => ({ patients: 2, appointments: visits, visits, prescriptions: visits, bills: visits });
const row = (id: string, name: string, weekly: readonly number[], active: boolean) => ({
  clinic_id: id,
  name,
  slug: name.toLowerCase().replaceAll(" ", "-"),
  status: "ACTIVE",
  timezone: "Asia/Kolkata",
  created_at: "2026-11-15T00:00:00Z",
  last_active_at: active ? "2026-12-23T09:00:00Z" : null,
  active_this_week: active,
  staff: { owners: 1, doctors: 2, front_desk: 1, members: 4, active_7d: 1 },
  totals: counts(140),
  weeks: weekly.map((v, i) => ({ start: WEEKS[i], counts: counts(v) })),
  health: { failed_messages_7d: 0, not_sent_7d: 0, failed_jobs_7d: 0, not_sent: active ? 0 : 3 },
});
const usage = (weeks: number) => ({
  generated_at: "2026-12-23T09:30:00Z",
  weeks: WEEKS.map((start) => ({ start, end: start.replace(/\d\d$/, (d) => String(Number(d) + 6).padStart(2, "0")) })),
  summary: { clinics: 3, active_clinics: 2, totals: counts(weeks === 4 ? 230 : 400), not_sent: 3 },
  clinics: [row("c1", "Sunrise Care Clinic", [0, 10, 92, 10], true), row("c2", "Neem Tree Clinic", [20, 20, 70, 8], true), row("c3", "Quiet Clinic", [0, 0, 0, 0], false)],
});

describe("Clinic usage figures (M10-P2c)", () => {
  it("finds the peak week, the busiest clinics first, and a tidy axis", () => {
    const u = usage(4) as never;
    expect(peakWeek(u)).toEqual({ label: "14–20 Dec", visits: 162 });
    expect(chartSeries((u as { clinics: never[] }).clinics).map((s) => s.name)).toEqual(["Neem Tree Clinic", "Sunrise Care Clinic"]); // 118 and 112 visits
    expect([niceMax(0), niceMax(7), niceMax(92), niceMax(162)]).toEqual([4, 10, 100, 200]);
  });
});

describe("Clinic usage screen (M10-P2c, issue #102)", () => {
  it("shows the tiles, the chart, the table, and the clinic opened from Full usage", async () => {
    const asked: (string | null)[] = [];
    mockApi({
      "GET /api/v1/me": () => json(200, ops()),
      "GET /api/v1/ops/clinics": () => json(200, { items: [] }),
      "GET /api/v1/ops/applications": () => json(200, { items: [] }),
      "GET /api/v1/ops/clinic-usage": (call) => {
        asked.push(call.search.get("weeks"));
        return json(200, usage(Number(call.search.get("weeks"))));
      },
    });
    render(
      <SessionProvider>
        <OpsShell>
          <UsageScreen />
        </OpsShell>
      </SessionProvider>,
    );

    // Visits, prescriptions and bills (the fixture gives all three the same total).
    expect(await screen.findAllByText("230", { selector: "p" })).toHaveLength(3);
    expect(screen.getByText("2 of 3", { selector: "p" })).toBeInTheDocument();
    expect(screen.getByText("Peak week: 14–20 Dec (162 visits)")).toBeInTheDocument();
    // The chart (a canvas) carries its figures in a hidden table: two clinics had visits.
    expect(within(screen.getByRole("table", { name: /^Visits by week, / })).getAllByRole("rowheader")).toHaveLength(2);

    // ?clinic=c2 from the inspector opens Neem Tree's week by week.
    expect(screen.getByRole("heading", { name: "Neem Tree Clinic, week by week" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Hide for Neem Tree Clinic" })).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(screen.getByRole("button", { name: "Details for Sunrise Care Clinic" }));
    expect(screen.getByRole("heading", { name: "Sunrise Care Clinic, week by week" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "8 weeks" }));
    await waitFor(() => expect(asked).toContain("8"));
    expect(await screen.findAllByText("400", { selector: "p" })).toHaveLength(3);
    expect(screen.getAllByText("Last 8 weeks").length).toBe(4);
  });
});
