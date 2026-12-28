import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CLINIC_A, membership, person } from "@/features/auth/testing";
import { renderInWorkspace, workspaceRoutes } from "@/features/patients/testing";
import { resetRefreshState } from "@/lib/auth/refresh";
import { json, mockApi } from "@/test/api";

import { InvoicesPage } from "./InvoicesPage";
import type { Invoice, InvoiceList } from "./api";

vi.mock("next/navigation", async () => (await import("@/test/navigation")).nextNavigationMock);

const owner = membership(CLINIC_A, "Alpha Clinic", "OWNER", {
  permissions: ["CLINIC_VIEW", "CLINIC_MANAGE", "STAFF_MANAGE"],
});

function invoice(overrides: Partial<Invoice> = {}): Invoice {
  return {
    id: "0192f0a0-0000-7000-8000-00000000e001",
    clinic_id: CLINIC_A,
    period: "2026-12",
    month: "December 2026",
    status: "ISSUED",
    plan: "SOLO",
    plan_name: "Solo",
    number: "ME/2026-27/0003",
    total_paise: 200_046,
    prices_include_gst: true,
    lines: [
      { position: 1, kind: "SUBSCRIPTION", description: "Solo plan, December 2026", quantity: 31, amount_paise: 200_000 },
      { position: 2, kind: "WHATSAPP", description: "WhatsApp messages", quantity: 4, amount_paise: 46 },
    ],
    issued_at: "2027-01-02T05:00:00+00:00",
    paid_at: null,
    paid_reference: null,
    credit_note: null,
    created_at: "2027-01-01T05:00:00+00:00",
    ...overrides,
  };
}

const PAYMENT = { seller_name: "MediEase", upi_id: "mediease.sample@upi" };

const routes = (list: InvoiceList) => ({
  ...workspaceRoutes,
  "GET /api/v1/me": () => json(200, person([owner])),
  "GET /api/v1/clinic/invoices": () => json(200, list),
});

beforeEach(() => resetRefreshState());
afterEach(() => vi.unstubAllGlobals());

describe("the owner's invoices (M8-P6, FR-BIL-WA-02)", () => {
  it("shows each invoice's month, number, state, lines and total, and says prices include GST", async () => {
    mockApi(routes({ items: [invoice()], payment: PAYMENT }));
    renderInWorkspace(<InvoicesPage />);
    const card = (await screen.findByRole("heading", { name: "December 2026" })).closest("li");
    expect(card).not.toBeNull();
    const inCard = within(card as HTMLElement);
    expect(inCard.getByText("ME/2026-27/0003")).toBeInTheDocument();
    expect(inCard.getByText("Issued 2 Jan 2027")).toBeInTheDocument();
    expect(inCard.getByRole("row", { name: /Solo plan, December 2026 31 ₹2,000.00/ })).toBeInTheDocument();
    expect(inCard.getByRole("row", { name: /Total ₹2,000.46/ })).toBeInTheDocument();
    expect(inCard.getByText("Prices include GST.")).toBeInTheDocument();
    expect(inCard.queryByText(/GST \d|CGST|SGST|IGST/)).not.toBeInTheDocument();
  });

  it("Q-P6-1: How to pay gives MediEase's UPI ID; none set, no note", async () => {
    mockApi(routes({ items: [], payment: PAYMENT }));
    const { unmount } = renderInWorkspace(<InvoicesPage />);
    const note = await screen.findByRole("note", { name: "How to pay" });
    expect(note).toHaveTextContent("mediease.sample@upi");
    expect(screen.getByText("No invoices yet.")).toBeInTheDocument();
    expect(screen.getByText(/after your trial ends/)).toBeInTheDocument();
    unmount();

    mockApi(routes({ items: [], payment: { seller_name: "MediEase", upi_id: null } }));
    renderInWorkspace(<InvoicesPage />);
    await screen.findByText("No invoices yet.");
    expect(screen.queryByRole("note", { name: "How to pay" })).not.toBeInTheDocument();
  });

  it("Q-P6-4: a paid invoice says when, with the UPI reference", async () => {
    mockApi(
      routes({
        items: [invoice({ status: "PAID", paid_at: "2027-01-05T06:00:00+00:00", paid_reference: "UPI-4021" })],
        payment: PAYMENT,
      }),
    );
    renderInWorkspace(<InvoicesPage />);
    expect(await screen.findByText("Paid on 5 Jan 2027")).toBeInTheDocument();
    expect(screen.getByText(/Paid with UPI ref UPI-4021\./)).toBeInTheDocument();
  });

  it("Download PDF opens the invoice's PDF from the API", async () => {
    const api = mockApi({
      ...routes({ items: [invoice()], payment: PAYMENT }),
      "GET /api/v1/clinic/invoices/0192f0a0-0000-7000-8000-00000000e001/invoice.pdf": () =>
        new Response("%PDF-1.7", { status: 200, headers: { "Content-Type": "application/pdf" } }),
    });
    Object.assign(URL, { createObjectURL: vi.fn(() => "blob:pdf"), revokeObjectURL: vi.fn() });
    const tab = { location: { href: "" }, close: vi.fn() };
    const opened = vi.spyOn(window, "open").mockReturnValueOnce(tab as unknown as Window);
    renderInWorkspace(<InvoicesPage />);
    const card = (await screen.findByRole("heading", { name: "December 2026" }, { timeout: 5000 })).closest("li");
    fireEvent.click(within(card as HTMLElement).getByRole("button", { name: "Download PDF for December 2026" }));
    await waitFor(() => expect(tab.location.href).toBe("blob:pdf"));
    expect(opened).toHaveBeenCalledWith("", "_blank");
    expect(api.calls.some((c) => c.path.endsWith("/invoice.pdf"))).toBe(true);
  }, 15_000);
  it("M8 credit notes: a cancelled invoice names its credit note and the reason, and opens it", async () => {
    const api = mockApi({
      ...routes({
        items: [
          invoice({
            status: "CANCELLED",
            paid_at: "2027-01-03T06:00:00+00:00",
            paid_reference: "UPI-4021",
            credit_note: { number: "ME/CN/2026-27/0001", issued_at: "2027-01-05T06:00:00+00:00", reason: "Charged on the wrong plan" },
          }),
        ],
        payment: PAYMENT,
      }),
      "GET /api/v1/clinic/invoices/0192f0a0-0000-7000-8000-00000000e001/credit-note.pdf": () =>
        new Response("%PDF-1.7", { status: 200, headers: { "Content-Type": "application/pdf" } }),
    });
    Object.assign(URL, { createObjectURL: vi.fn(() => "blob:note"), revokeObjectURL: vi.fn() });
    const tab = { location: { href: "" }, close: vi.fn() };
    vi.spyOn(window, "open").mockReturnValueOnce(tab as unknown as Window);
    renderInWorkspace(<InvoicesPage />);
    const card = (await screen.findByRole("heading", { name: "December 2026" }, { timeout: 5000 })).closest("li");
    const inCard = within(card as HTMLElement);
    expect(inCard.getByText("Cancelled 5 Jan 2027")).toBeInTheDocument();
    const note = inCard.getByRole("note");
    expect(note).toHaveTextContent("Cancelled in full by credit note ME/CN/2026-27/0001.");
    expect(note).toHaveTextContent("MediEase will contact you about the amount you paid.");
    expect(note).toHaveTextContent("Reason: Charged on the wrong plan");
    fireEvent.click(inCard.getByRole("button", { name: "Download credit note for December 2026" }));
    await waitFor(() => expect(tab.location.href).toBe("blob:note"));
    expect(api.calls.some((c) => c.path.endsWith("/credit-note.pdf"))).toBe(true);
  }, 15_000);

  it("an invoice not cancelled has no credit note button", async () => {
    mockApi(routes({ items: [invoice()], payment: PAYMENT }));
    renderInWorkspace(<InvoicesPage />);
    await screen.findByRole("heading", { name: "December 2026" }, { timeout: 5000 });
    expect(screen.queryByRole("button", { name: /Download credit note/ })).not.toBeInTheDocument();
  }, 15_000);
});
