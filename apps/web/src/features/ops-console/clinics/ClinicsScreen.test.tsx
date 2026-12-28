import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SessionProvider } from "@/features/auth/SessionProvider";
import { ops } from "@/features/auth/testing";
import { resetRefreshState } from "@/lib/auth/refresh";
import { apiError, json, mockApi, noContent, type Recorded } from "@/test/api";
import { navigation, resetNavigation } from "@/test/navigation";

import { OpsShell } from "../OpsShell";
import { ClinicsScreen } from "./ClinicsScreen";
import { zoneOptions } from "./TimezoneDialog";
import { cards, delivery, filtered, kpis, people, planOption } from "./model";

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

const WEEKS = ["2026-11-30", "2026-12-07", "2026-12-14", "2026-12-21"];
const counts = (visits: number) => ({ patients: 1, appointments: visits, visits, prescriptions: visits, bills: visits });

function clinic(id: string, name: string, status: "ACTIVE" | "SUSPENDED", plan: "SOLO" | "CLINIC" | "PLUS", onboarding: unknown = null) {
  return {
    id,
    name,
    slug: name.toLowerCase().replaceAll(" ", "-"),
    timezone: "Asia/Kolkata",
    status,
    onboarding,
    subscription: { plan, plan_name: { SOLO: "Solo", CLINIC: "Clinic", PLUS: "Clinic Plus" }[plan], trial_state: "NONE", trial_ends_at: null, trial_days_left: null },
  };
}

function row(id: string, weekly: readonly number[], notSent: number) {
  return {
    clinic_id: id,
    last_active_at: "2026-12-23T09:00:00Z",
    active_this_week: true,
    staff: { owners: 1, doctors: 1, front_desk: 1, members: 3, active_7d: 2 },
    totals: counts(weekly.reduce((a, b) => a + b, 0)),
    weeks: weekly.map((v, i) => ({ start: WEEKS[i], counts: counts(v) })),
    health: { failed_messages_7d: 0, not_sent_7d: notSent, failed_jobs_7d: 0, not_sent: notSent },
  };
}

const CLINICS = {
  items: [
    clinic("c1", "Sunrise Care Clinic", "ACTIVE", "PLUS", {
      started_at: "2026-11-14T22:50:00Z",
      clinic_created_at: "2026-11-14T23:00:00Z",
      doctors_added_at: null,
      staff_invited_at: null,
      patients_imported_at: "2026-11-15T01:00:00Z",
    }),
    clinic("c2", "Neem Tree Clinic", "ACTIVE", "CLINIC"),
    clinic("c3", "Riverbend Health Clinic", "SUSPENDED", "CLINIC"),
  ],
};
const USAGE = {
  generated_at: "2026-12-23T09:30:00Z",
  weeks: WEEKS.map((start) => ({ start, end: start })),
  summary: { clinics: 3, active_clinics: 2, totals: counts(160), not_sent: 7 },
  clinics: [row("c1", [0, 10, 40, 12], 5), row("c2", [20, 20, 30, 28], 2), row("c3", [0, 0, 0, 0], 0)],
};

function routes(extra: Record<string, (call: Recorded) => Response> = {}) {
  mockApi({
    "GET /api/v1/me": () => json(200, ops()),
    "GET /api/v1/ops/clinics": () => json(200, CLINICS),
    "GET /api/v1/ops/clinic-usage": () => json(200, USAGE),
    "GET /api/v1/ops/applications": () => json(200, { items: [{ id: "a1" }] }),
    // M8-P1: no clinic has its own WhatsApp number unless a test says so.
    "GET /api/v1/ops/clinics/c1/whatsapp": () => json(200, { connection: null }),
    "GET /api/v1/ops/clinics/c2/whatsapp": () => json(200, { connection: null }),
    "GET /api/v1/ops/clinics/c3/whatsapp": () => json(200, { connection: null }),
    ...extra,
  });
}

async function renderScreen() {
  render(
    <SessionProvider>
      <OpsShell>
        <ClinicsScreen />
      </OpsShell>
    </SessionProvider>,
  );
  return screen.findByRole("heading", { level: 1, name: "Clinics" });
}

describe("Clinics figures (M10-P2c)", () => {
  it("joins clinics and usage, and filters by search, status and plan", () => {
    const list = cards(CLINICS.items as never, USAGE as never);
    expect(list.map((c) => [c.clinic.name, c.visits, c.delivery.label])).toEqual([
      ["Sunrise Care Clinic", 62, "5 not sent"],
      ["Neem Tree Clinic", 98, "2 not sent"],
      ["Riverbend Health Clinic", 0, "No problems"],
    ]);
    expect(filtered(list, "neem", "ALL", "ALL").map((c) => c.clinic.slug)).toEqual(["neem-tree-clinic"]);
    expect(filtered(list, "", "SUSPENDED", "ALL").map((c) => c.clinic.slug)).toEqual(["riverbend-health-clinic"]);
    expect(filtered(list, "", "ALL", "PLUS").map((c) => c.clinic.slug)).toEqual(["sunrise-care-clinic"]);
    expect(kpis(USAGE as never)).toMatchObject({ active: 2, clinics: 3, visits: 160, notSent: 7, switchedOff: 2 });
  });

  it("words delivery, people and plans as the mockup does", () => {
    expect(delivery(null)).toMatchObject({ ok: true, label: "No problems" });
    expect(people(row("x", [1], 0) as never)).toBe("3 people (2 active in 7 days)");
    expect(planOption("PLUS")).toBe("Clinic Plus (₹5,000/mo)");
  });
});

describe("Clinics screen (M10-P2c, issue #102)", () => {
  it("shows the four KPIs, the clinics newest first and the first clinic's inspector", async () => {
    routes();
    await renderScreen();

    expect(await screen.findByText("2 of 3")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Visits \(last 4 wks\)/ })).toHaveAttribute("href", "/ops/usage");
    expect(screen.getByText("7 not sent")).toBeInTheDocument();
    expect(screen.getByText("Switched off on 2 clinics")).toBeInTheDocument();
    expect(await screen.findByText("1 application to review →")).toBeInTheDocument();

    const list = screen.getByRole("list", { name: "Clinic list" });
    expect(within(list).getAllByRole("button").map((b) => b.querySelector("span")?.textContent)).toEqual([
      "Sunrise Care Clinic",
      "Neem Tree Clinic",
      "Riverbend Health Clinic",
    ]);
    const inspector = screen.getByRole("complementary", { name: "Selected clinic" });
    expect(within(inspector).getByRole("heading", { name: "Sunrise Care Clinic" })).toBeInTheDocument();
    expect(within(inspector).getByText("15 Nov 2026, 04:20 IST")).toBeInTheDocument();
    expect(within(inspector).getByText("3 people (2 active in 7 days)")).toBeInTheDocument();
    expect(within(inspector).getByText("62 visits · 62 Rx")).toBeInTheDocument();
  });

  it("filters by status and the header search, and selecting a card opens it", async () => {
    routes();
    await renderScreen();
    await screen.findByText("2 of 3");

    fireEvent.click(screen.getByRole("button", { name: "Suspended" }));
    const list = screen.getByRole("list", { name: "Clinic list" });
    expect(within(list).getAllByRole("button")).toHaveLength(1);
    const inspector = screen.getByRole("complementary", { name: "Selected clinic" });
    expect(within(inspector).getByRole("button", { name: "Reactivate" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "All" }));
    fireEvent.change(screen.getByRole("searchbox", { name: "Jump to clinic" }), { target: { value: "neem" } });
    expect(within(screen.getByRole("list", { name: "Clinic list" })).getAllByRole("button")).toHaveLength(1);
    expect(within(inspector).getByRole("heading", { name: "Neem Tree Clinic" })).toBeInTheDocument();
  });

  it("Save plan is enabled only once the plan changes, and saves it", async () => {
    let sent: unknown = null;
    routes({
      "PUT /api/v1/ops/clinics/c1/plan": (call) => {
        sent = call.body;
        return json(200, {});
      },
    });
    await renderScreen();
    const inspector = await screen.findByRole("complementary", { name: "Selected clinic" });
    const save = await within(inspector).findByRole("button", { name: "Save plan" });
    expect(save).toBeDisabled();
    fireEvent.change(within(inspector).getByLabelText("Subscription plan"), { target: { value: "CLINIC" } });
    expect(save).toBeEnabled();
    fireEvent.click(save);
    await waitFor(() => expect(sent).toEqual({ plan: "CLINIC" }));
    expect(await screen.findByText("Updated Sunrise Care Clinic to Clinic")).toBeInTheDocument();
  });

  it("Suspend asks for a reason, and a note for Other, before it suspends", async () => {
    let sent: unknown = null;
    routes({
      "POST /api/v1/ops/clinics/c1/suspend": (call) => {
        sent = call.body;
        return noContent();
      },
    });
    await renderScreen();
    const inspector = await screen.findByRole("complementary", { name: "Selected clinic" });
    fireEvent.click(await within(inspector).findByRole("button", { name: "Suspend…" }));
    const dialog = await screen.findByRole("dialog", { name: "Suspend Sunrise Care Clinic" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Suspend the clinic" }));
    expect(within(dialog).getByText("Choose a reason.")).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText(/Reason/), { target: { value: "OTHER" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Suspend the clinic" }));
    expect(within(dialog).getByText("Please write a note when choosing Other.")).toBeInTheDocument();
    expect(sent).toBeNull();
    fireEvent.change(within(dialog).getByLabelText("Note for MediEase"), { target: { value: "Asked by phone" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Suspend the clinic" }));
    await waitFor(() => expect(sent).toEqual({ reason: "OTHER", note: "Asked by phone" }));
    expect(await screen.findByText("Sunrise Care Clinic suspended")).toBeInTheDocument();
  });
});

const CONNECTION = {
  id: "w1",
  status: "ACTIVE",
  phone_number_id: "106540352242922",
  waba_id: "102290129340398",
  display_phone: "+91 90000 00001",
  verified_name: "Sunrise Care Clinic",
  quality_rating: "GREEN",
  connected_at: "2026-12-28T06:00:00Z",
  error_code: null,
  error_at: null,
};

describe("a clinic's own WhatsApp number (M8-P1, FR-BIL-WA-01)", () => {
  it("Connect asks for the four details and the templates, then shows the number Meta confirmed", async () => {
    let body: unknown = null;
    routes({
      "PUT /api/v1/ops/clinics/c1/whatsapp": (call) => {
        body = call.body;
        return json(200, { connection: CONNECTION });
      },
    });
    await renderScreen();
    const section = await screen.findByRole("group", { name: "WhatsApp number" }, { timeout: 5000 });
    expect(await within(section).findByText(/Sends from MediEase's number/, {}, { timeout: 5000 })).toBeInTheDocument();
    fireEvent.click(within(section).getByRole("button", { name: "Connect…" }));
    const dialog = await screen.findByRole("dialog", { name: "Connect a WhatsApp number" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Check and connect" }));
    expect(within(dialog).getByText("Enter the phone number id.")).toBeInTheDocument();
    expect(within(dialog).getByText(/Confirm the templates are approved first/)).toBeInTheDocument();
    expect(within(dialog).getByLabelText(/Access token/)).toHaveAttribute("type", "password");
    expect(within(dialog).getByLabelText(/App secret/)).toHaveAttribute("type", "password");
    fireEvent.change(within(dialog).getByLabelText(/Phone number ID/), { target: { value: " 106540352242922 " } });
    fireEvent.change(within(dialog).getByLabelText(/WhatsApp Business account ID/), { target: { value: "102290129340398" } });
    fireEvent.change(within(dialog).getByLabelText(/Access token/), { target: { value: "EAAG-synthetic-token-0123456789" } });
    fireEvent.change(within(dialog).getByLabelText(/App secret/), { target: { value: "synthetic-app-secret-01" } });
    fireEvent.click(within(dialog).getByRole("checkbox"));
    fireEvent.click(within(dialog).getByRole("button", { name: "Check and connect" }));
    await waitFor(() =>
      expect(body).toEqual({
        phone_number_id: "106540352242922",
        waba_id: "102290129340398",
        access_token: "EAAG-synthetic-token-0123456789",
        app_secret: "synthetic-app-secret-01",
        templates_approved: true,
      }),
    );
    expect(await screen.findByText("Connected +91 90000 00001 for Sunrise Care Clinic")).toBeInTheDocument();
    expect(within(section).getByText("+91 90000 00001")).toBeInTheDocument();
    expect(within(section).getByText("Sending")).toBeInTheDocument();
    expect(within(section).getByRole("button", { name: "Replace…" })).toBeInTheDocument();
  }, 20_000);

  it("says why Meta refused the details", async () => {
    routes({
      "PUT /api/v1/ops/clinics/c1/whatsapp": () =>
        apiError(422, "MSG_CONNECTION_CHECK_FAILED", "Meta did not accept these details: the access token was refused."),
    });
    await renderScreen();
    const section = await screen.findByRole("group", { name: "WhatsApp number" }, { timeout: 5000 });
    fireEvent.click(await within(section).findByRole("button", { name: "Connect…" }, { timeout: 5000 }));
    const dialog = await screen.findByRole("dialog", { name: "Connect a WhatsApp number" });
    for (const [label, value] of [
      [/Phone number ID/, "106540352242922"],
      [/WhatsApp Business account ID/, "102290129340398"],
      [/Access token/, "EAAG-synthetic-token-0123456789"],
      [/App secret/, "synthetic-app-secret-01"],
    ] as const) {
      fireEvent.change(within(dialog).getByLabelText(label), { target: { value } });
    }
    fireEvent.click(within(dialog).getByRole("checkbox"));
    fireEvent.click(within(dialog).getByRole("button", { name: "Check and connect" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("the access token was refused");
  }, 20_000);

  it("Q-P1-4: a connection in error says messages are not sent; Disconnect goes back to MediEase's number", async () => {
    let deleted = false;
    routes({
      "GET /api/v1/ops/clinics/c1/whatsapp": () =>
        json(200, { connection: { ...CONNECTION, status: "ERROR", error_code: "MSG_PROVIDER_AUTH", error_at: "2026-12-29T06:00:00Z" } }),
      "DELETE /api/v1/ops/clinics/c1/whatsapp": () => {
        deleted = true;
        return noContent();
      },
    });
    await renderScreen();
    const section = await screen.findByRole("group", { name: "WhatsApp number" }, { timeout: 5000 });
    expect(await within(section).findByRole("note", {}, { timeout: 5000 })).toHaveTextContent(
      "Meta refused this number's token on 29 Dec 2026. The clinic's WhatsApp messages are not sent",
    );
    expect(within(section).getByText("Error")).toBeInTheDocument();
    fireEvent.click(within(section).getByRole("button", { name: "Disconnect…" }));
    const dialog = await screen.findByRole("dialog", { name: "Disconnect the WhatsApp number" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Disconnect" }));
    await waitFor(() => expect(deleted).toBe(true));
    expect(await within(section).findByText(/Sends from MediEase's number/)).toBeInTheDocument();
  }, 20_000);
});

describe("a clinic's timezone, changed by MediEase (issue #133)", () => {
  it("lists Asia/Kolkata first and keeps the current zone", () => {
    const zones = zoneOptions("Etc/Sample");
    expect(zones[0]).toBe("Asia/Kolkata");
    expect(zones).toContain("Etc/Sample");
    expect(new Set(zones).size).toBe(zones.length);
  });

  it("Change… sends the new zone; a clinic with bookings is refused with the reason", async () => {
    const bodies: unknown[] = [];
    routes({
      "PUT /api/v1/ops/clinics/c1/timezone": (call) => {
        bodies.push(call.body);
        return bodies.length === 1
          ? apiError(409, "CLN_CLINIC_HAS_BOOKINGS", "This clinic has 3 upcoming bookings. Its timezone can be changed once they are over, moved or cancelled.")
          : json(200, { id: "c1", timezone: "Asia/Dubai" });
      },
    });
    await renderScreen();
    const inspector = await screen.findByRole("complementary", { name: "Selected clinic" });
    expect(within(inspector).getByText("Asia/Kolkata")).toBeInTheDocument();
    fireEvent.click(within(inspector).getByRole("button", { name: "Change… the timezone" }));
    const dialog = await screen.findByRole("dialog", { name: "Change the timezone" });
    const submit = within(dialog).getByRole("button", { name: "Change the timezone" });
    expect(submit).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText("Timezone"), { target: { value: "Asia/Dubai" } });
    fireEvent.click(submit);
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("This clinic has 3 upcoming bookings");
    fireEvent.change(within(dialog).getByLabelText("Timezone"), { target: { value: "Asia/Dubai" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Change the timezone" }));
    expect(await screen.findByText("Sunrise Care Clinic now runs on Asia/Dubai")).toBeInTheDocument();
    expect(bodies).toEqual([{ timezone: "Asia/Dubai" }, { timezone: "Asia/Dubai" }]);
  }, 20_000);
});
