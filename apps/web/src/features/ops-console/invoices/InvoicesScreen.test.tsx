import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SessionProvider } from "@/features/auth/SessionProvider";
import { ops } from "@/features/auth/testing";
import { resetRefreshState } from "@/lib/auth/refresh";
import { json, mockApi } from "@/test/api";
import { navigation, resetNavigation } from "@/test/navigation";

import { OpsShell } from "../OpsShell";
import { checks, InvoicesScreen, monthsOf, type OpsInvoiceSummary } from "./InvoicesScreen";

vi.mock("next/navigation", async () => (await import("@/test/navigation")).nextNavigationMock);

beforeEach(() => {
  resetNavigation();
  navigation.pathname = "/ops/invoices";
  resetRefreshState();
  document.cookie = "me_csrf=csrf-token; path=/";
});

afterEach(() => {
  document.cookie = "me_csrf=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT";
});

const A = "0192f0a0-0000-7000-8000-00000000e0a1";
const B = "0192f0a0-0000-7000-8000-00000000e0b1";
const OLD = "0192f0a0-0000-7000-8000-00000000e0c1";

function summary(overrides: Partial<OpsInvoiceSummary> = {}): OpsInvoiceSummary {
  return {
    id: A,
    clinic_id: "c1",
    clinic_name: "Sunrise Care Clinic",
    period: "2026-12",
    month: "December 2026",
    status: "DRAFT",
    plan: "SOLO",
    number: null,
    total_paise: 200_046,
    unpriced_messages: 0,
    unrecorded_messages: 0,
    issued_at: null,
    paid_at: null,
    ...overrides,
  };
}

const detail = (s: OpsInvoiceSummary) => ({
  ...s,
  plan_name: "Solo",
  prices_include_gst: true,
  lines: [
    { position: 1, kind: "SUBSCRIPTION", description: "Solo plan, December 2026", quantity: 31, amount_paise: 200_000 },
    { position: 2, kind: "WHATSAPP", description: "WhatsApp messages", quantity: 4, amount_paise: 46 },
  ],
  created_at: "2027-01-01T05:00:00+00:00",
  paid_reference: s.status === "PAID" ? "UPI-9" : null,
  voided_at: null,
});

const frame = {
  "GET /api/v1/me": () => json(200, ops()),
  "GET /api/v1/ops/clinics": () => json(200, { items: [] }),
  "GET /api/v1/ops/applications": () => json(200, { items: [] }),
  "GET /api/v1/ops/clinic-usage": () => json(200, { generated_at: "2027-01-01T05:00:00Z", weeks: [], summary: {}, clinics: [] }),
};

function show() {
  render(
    <SessionProvider>
      <OpsShell>
        <InvoicesScreen />
      </OpsShell>
    </SessionProvider>,
  );
}

describe("ops Billing → Invoices (M8-P6, FR-BIL-WA-02)", () => {
  it("lists the months newest first and words the checks", () => {
    expect(monthsOf([summary(), summary({ period: "2026-11" }), summary({ period: "2027-01" })])).toEqual(["2027-01", "2026-12", "2026-11"]);
    expect(checks(summary())).toBeNull();
    expect(checks(summary({ unpriced_messages: 2, unrecorded_messages: 1 }))).toBe(
      "1 priced message missing from the ledger; 2 messages not priced yet",
    );
  });

  it("shows the latest month's invoices with the selected one's lines, and issues a draft after confirming", async () => {
    let issued = false;
    const api = mockApi({
      ...frame,
      "GET /api/v1/ops/invoices": () =>
        json(200, {
          items: [
            summary(issued ? { status: "ISSUED", number: "ME/2026-27/0001" } : {}),
            summary({ id: B, clinic_id: "c2", clinic_name: "Lotus Clinic", unpriced_messages: 3 }),
            summary({ id: OLD, period: "2026-11", month: "November 2026", status: "PAID", number: "ME/2026-27/0000" }),
          ],
        }),
      [`GET /api/v1/ops/invoices/${A}`]: () => json(200, detail(summary(issued ? { status: "ISSUED", number: "ME/2026-27/0001" } : {}))),
      [`GET /api/v1/ops/invoices/${B}`]: () => json(200, detail(summary({ id: B }))),
      [`POST /api/v1/ops/invoices/${A}/issue`]: () => {
        issued = true;
        return json(200, detail(summary({ status: "ISSUED", number: "ME/2026-27/0001" })));
      },
    });
    show();

    const list = await screen.findByRole("list", { name: "Invoices for December 2026" }, { timeout: 5000 });
    expect(within(list).getAllByRole("button")).toHaveLength(2);
    expect(within(list).getByLabelText("3 messages not priced yet")).toBeInTheDocument();
    const inspector = screen.getByRole("complementary", { name: "Selected invoice" });
    expect(await within(inspector).findByRole("row", { name: /Solo plan, December 2026 31 ₹2,000.00/ })).toBeInTheDocument();
    expect(within(inspector).getByRole("row", { name: /Total ₹2,000.46/ })).toBeInTheDocument();

    fireEvent.click(within(inspector).getByRole("button", { name: "Issue…" }));
    const dialog = await screen.findByRole("dialog", { name: "Issue the invoice to Sunrise Care Clinic" });
    expect(dialog).toHaveTextContent("The clinic's owners are told in the app and by email");
    fireEvent.click(within(dialog).getByRole("button", { name: "Issue the invoice" }));
    await waitFor(() => expect(api.calls.some((c) => c.method === "POST" && c.path.endsWith("/issue"))).toBe(true));
    expect(await screen.findByText("Issued the invoice to Sunrise Care Clinic")).toBeInTheDocument();
    expect(await within(screen.getByRole("complementary", { name: "Selected invoice" })).findByRole("button", { name: "Mark paid…" })).toBeInTheDocument();
  }, 20_000);

  it("Mark paid asks for the UPI reference and sends it", async () => {
    const issuedOne = summary({ status: "ISSUED", number: "ME/2026-27/0001" });
    const api = mockApi({
      ...frame,
      "GET /api/v1/ops/invoices": () => json(200, { items: [issuedOne] }),
      [`GET /api/v1/ops/invoices/${A}`]: () => json(200, detail(issuedOne)),
      [`POST /api/v1/ops/invoices/${A}/mark-paid`]: () => json(200, detail(summary({ status: "PAID", number: "ME/2026-27/0001" }))),
    });
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Mark paid…" }, { timeout: 5000 }));
    const dialog = await screen.findByRole("dialog", { name: "Mark ME/2026-27/0001 paid" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Mark paid" }));
    expect(await within(dialog).findByText("Enter the UPI reference the clinic paid with.")).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText(/UPI reference/), { target: { value: " UPI-4021 " } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Mark paid" }));
    await waitFor(() => expect(api.calls.find((c) => c.method === "POST")?.body).toEqual({ reference: "UPI-4021" }));
  }, 20_000);

  it("a void month can be drafted again; with no invoices, the empty state", async () => {
    const voided = summary({ status: "VOID" });
    const api = mockApi({
      ...frame,
      "GET /api/v1/ops/invoices": [() => json(200, { items: [voided] }), () => json(200, { items: [] })],
      [`GET /api/v1/ops/invoices/${A}`]: () => json(200, detail(voided)),
      "POST /api/v1/ops/clinics/c1/invoices": () => json(201, detail(summary({ id: B }))),
    });
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Draft again" }, { timeout: 5000 }));
    await waitFor(() => expect(api.calls.find((c) => c.method === "POST")?.body).toEqual({ period: "2026-12" }));
    expect(await screen.findByRole("heading", { name: "No invoices yet." })).toBeInTheDocument();
  }, 20_000);
});
