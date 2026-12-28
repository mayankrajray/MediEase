import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SessionProvider } from "@/features/auth/SessionProvider";
import { ops } from "@/features/auth/testing";
import { resetRefreshState } from "@/lib/auth/refresh";
import { apiError, json, mockApi } from "@/test/api";
import { navigation, resetNavigation } from "@/test/navigation";

import { OpsShell } from "../OpsShell";
import { endedMonths } from "./DraftMonthDialog";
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
    credit_number: null,
    credited_at: null,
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
  credit_note:
    s.credit_number === null ? null : { number: s.credit_number, issued_at: s.credited_at ?? "2027-01-05T06:00:00+00:00", reason: "Charged on the wrong plan" },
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

  it("lists the twelve months before the one it is in India, newest first", () => {
    expect(endedMonths(new Date("2027-01-15T06:00:00Z"), 3)).toEqual([
      { period: "2026-12", label: "December 2026" },
      { period: "2026-11", label: "November 2026" },
      { period: "2026-10", label: "October 2026" },
    ]);
    // 31 December 19:00 UTC is already 1 January in India: December has ended.
    expect(endedMonths(new Date("2026-12-31T19:00:00Z"), 1)).toEqual([{ period: "2026-12", label: "December 2026" }]);
    expect(endedMonths(new Date("2026-12-31T18:00:00Z"))).toHaveLength(12);
  });

  it("Draft a month drafts the chosen clinic's month, then shows that month with the new draft", async () => {
    const target = endedMonths(new Date())[2];
    if (target === undefined) throw new Error("no month");
    const NEW = "0192f0a0-0000-7000-8000-00000000e0d1";
    const drafted = summary({ id: NEW, clinic_id: "c2", clinic_name: "Lotus Clinic", period: target.period, month: target.label });
    let done = false;
    const api = mockApi({
      ...frame,
      "GET /api/v1/ops/clinics": () =>
        json(200, {
          items: [
            { id: "c1", name: "Sunrise Care Clinic", slug: "sunrise", status: "ACTIVE" },
            { id: "c2", name: "Lotus Clinic", slug: "lotus", status: "ACTIVE" },
          ],
        }),
      "GET /api/v1/ops/invoices": () => json(200, { items: done ? [summary(), drafted] : [summary()] }),
      [`GET /api/v1/ops/invoices/${A}`]: () => json(200, detail(summary())),
      [`GET /api/v1/ops/invoices/${NEW}`]: () => json(200, detail(drafted)),
      "POST /api/v1/ops/clinics/c2/invoices": () => {
        done = true;
        return json(201, detail(drafted));
      },
    });
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Draft a month" }, { timeout: 5000 }));
    const dialog = await screen.findByRole("dialog", { name: "Draft a month" });
    const clinic = await within(dialog).findByLabelText("Clinic", {}, { timeout: 5000 });
    // Sorted by name: Lotus Clinic first.
    expect(within(clinic).getAllByRole("option").map((o) => o.textContent)).toEqual(["Lotus Clinic", "Sunrise Care Clinic"]);
    const month = within(dialog).getByLabelText("Month");
    expect(within(month).getAllByRole("option")).toHaveLength(12);
    fireEvent.change(month, { target: { value: target.period } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Draft the invoice" }));
    await waitFor(() => expect(api.calls.find((c) => c.method === "POST")?.body).toEqual({ period: target.period }));
    expect(await screen.findByText(`Drafted ${target.label} for Lotus Clinic`)).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "Draft a month" })).not.toBeInTheDocument();
    expect(await screen.findByRole("list", { name: `Invoices for ${target.label}` }, { timeout: 5000 })).toBeInTheDocument();
    expect(await within(screen.getByRole("complementary", { name: "Selected invoice" })).findByRole("heading", { name: "Lotus Clinic" })).toBeInTheDocument();
  }, 20_000);

  it("Draft a month says why nothing was drafted", async () => {
    mockApi({
      ...frame,
      "GET /api/v1/ops/clinics": () => json(200, { items: [{ id: "c1", name: "Sunrise Care Clinic", slug: "sunrise", status: "ACTIVE" }] }),
      "GET /api/v1/ops/invoices": () => json(200, { items: [] }),
      "POST /api/v1/ops/clinics/c1/invoices": [
        () => apiError(409, "SUB_NOTHING_TO_INVOICE", "That month already has an invoice, or there is nothing to charge for it."),
        () => apiError(422, "SUB_MONTH_NOT_ENDED", "Only a month that has ended can be invoiced."),
      ],
    });
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Draft a month" }, { timeout: 5000 }));
    const dialog = await screen.findByRole("dialog", { name: "Draft a month" });
    await within(dialog).findByLabelText("Clinic", {}, { timeout: 5000 });
    fireEvent.click(within(dialog).getByRole("button", { name: "Draft the invoice" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(/Nothing was drafted\. Sunrise Care Clinic already has an open invoice/);
    fireEvent.click(within(dialog).getByRole("button", { name: "Draft the invoice" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(/has not ended yet where Sunrise Care Clinic is/);
  }, 20_000);
  it("M8 credit notes: Cancel with credit note asks for the reason, then shows the credit note", async () => {
    const issuedOne = summary({ status: "ISSUED", number: "ME/2026-27/0001" });
    const cancelled = summary({
      status: "CANCELLED",
      number: "ME/2026-27/0001",
      credit_number: "ME/CN/2026-27/0001",
      credited_at: "2027-01-05T06:00:00+00:00",
    });
    let done = false;
    const api = mockApi({
      ...frame,
      "GET /api/v1/ops/invoices": () => json(200, { items: [done ? cancelled : issuedOne] }),
      [`GET /api/v1/ops/invoices/${A}`]: () => json(200, detail(done ? cancelled : issuedOne)),
      [`POST /api/v1/ops/invoices/${A}/cancel`]: () => {
        done = true;
        return json(200, detail(cancelled));
      },
    });
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Cancel with credit note…" }, { timeout: 5000 }));
    const dialog = await screen.findByRole("dialog", { name: "Cancel ME/2026-27/0001 with a credit note" });
    expect(dialog).toHaveTextContent("cannot be undone");
    fireEvent.click(within(dialog).getByRole("button", { name: "Issue the credit note" }));
    expect(await within(dialog).findByText("Enter why the invoice is cancelled.")).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText(/Reason/), { target: { value: " Charged on the wrong plan " } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Issue the credit note" }));
    await waitFor(() => expect(api.calls.find((c) => c.method === "POST")?.body).toEqual({ reason: "Charged on the wrong plan" }));
    expect(await screen.findByText("Cancelled ME/2026-27/0001 with a credit note")).toBeInTheDocument();

    const inspector = screen.getByRole("complementary", { name: "Selected invoice" });
    const note = await within(inspector).findByRole("note", {}, { timeout: 5000 });
    expect(note).toHaveTextContent("Cancelled in full by credit note ME/CN/2026-27/0001 on 5 Jan 2027.");
    expect(note).toHaveTextContent("Reason: Charged on the wrong plan");
    expect(within(inspector).getByRole("button", { name: "Credit note PDF" })).toBeInTheDocument();
    // The month is free again: Draft again, and no second cancel.
    expect(within(inspector).getByRole("button", { name: "Draft again" })).toBeInTheDocument();
    expect(within(inspector).queryByRole("button", { name: "Cancel with credit note…" })).not.toBeInTheDocument();
    expect(screen.getByText(/cancelled by ME\/CN\/2026-27\/0001/)).toBeInTheDocument();
  }, 20_000);
});
