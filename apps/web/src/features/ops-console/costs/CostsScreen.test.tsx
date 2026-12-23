import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SessionProvider } from "@/features/auth/SessionProvider";
import { ops } from "@/features/auth/testing";
import { resetRefreshState } from "@/lib/auth/refresh";
import { json, mockApi } from "@/test/api";
import { navigation, resetNavigation } from "@/test/navigation";

import { OpsShell } from "../OpsShell";
import { CostsScreen, currentMonth, monthName } from "./CostsScreen";

vi.mock("next/navigation", async () => (await import("@/test/navigation")).nextNavigationMock);

beforeEach(() => {
  resetNavigation();
  navigation.pathname = "/ops/messaging-costs";
  resetRefreshState();
  document.cookie = "me_csrf=csrf-token; path=/";
});

afterEach(() => {
  document.cookie = "me_csrf=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT";
});

const health = (notSent: number) => ({ failed_messages_7d: 0, not_sent_7d: 0, failed_jobs_7d: 0, not_sent: notSent });
const USAGE = {
  generated_at: "2026-12-23T09:30:00Z",
  weeks: [],
  summary: { clinics: 3, active_clinics: 3, totals: {}, not_sent: 13 },
  clinics: [{ clinic_id: "c1", health: health(8) }, { clinic_id: "c2", health: health(5) }, { clinic_id: "c3", health: health(0) }],
};
const COSTS = {
  month: "2026-12",
  cost_paise: 1413,
  clinics: [
    {
      clinic_id: "c1",
      clinic_name: "Sunrise Care Clinic",
      messages: 18,
      unpriced: 0,
      cost_paise: 1413,
      channels: [{ channel: "WHATSAPP", messages: 18, priced: 18, unpriced: 0, cost_paise: 1413 }],
    },
  ],
};

describe("Messaging costs (M10-P2c, issue #102)", () => {
  it("names the month in India time", () => {
    expect(currentMonth(new Date("2026-12-31T19:00:00Z"))).toBe("2027-01"); // 00:30 IST on 1 Jan
    expect(monthName("2026-12")).toBe("December 2026");
  });

  it("shows the three tiles and each clinic's cost, and the empty state for a quiet month", async () => {
    mockApi({
      "GET /api/v1/me": () => json(200, ops()),
      "GET /api/v1/ops/clinics": () => json(200, { items: [] }),
      "GET /api/v1/ops/applications": () => json(200, { items: [] }),
      "GET /api/v1/ops/clinic-usage": () => json(200, USAGE),
      "GET /api/v1/ops/messaging-costs": (call) =>
        json(200, call.search.get("month") === "2026-11" ? { month: "2026-11", cost_paise: 0, clinics: [] } : COSTS),
    });
    render(
      <SessionProvider>
        <OpsShell>
          <CostsScreen />
        </OpsShell>
      </SessionProvider>,
    );

    expect(await screen.findByText("₹14.13", { selector: "p" })).toBeInTheDocument();
    expect(screen.getByText("18", { selector: "p" })).toBeInTheDocument();
    expect(await screen.findByText("2 clinics")).toBeInTheDocument();
    expect(screen.getByText("13 messages not sent in last 4 wks")).toBeInTheDocument();
    const table = screen.getByRole("table", { name: "Messaging costs per clinic and channel" });
    expect(within(table).getByRole("rowheader", { name: "Sunrise Care Clinic" })).toBeInTheDocument();
    expect(within(table).getByText("WhatsApp")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Month"), { target: { value: "2026-11" } });
    expect(await screen.findByRole("heading", { name: "No messages were sent in this month." })).toBeInTheDocument();
    expect(screen.getAllByText("November 2026").length).toBeGreaterThan(0);
  });
});
