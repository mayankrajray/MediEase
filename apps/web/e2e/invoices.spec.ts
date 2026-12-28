import { expect, test, type Browser, type Page } from "@playwright/test";

import { expectAccessible, noHorizontalScroll } from "./portal-support";
import { OWNER, PASSWORD } from "./queue-support";

/**
 * M8-P6 (issue #122; FR-BIL-WA-02; Q5, Q8, Q-P6-1..4): MediEase's invoices on the drafts `make seed`
 * gives the two sample clinics (seed_invoices.py, last month). Ops issue Sample Clinic's draft and
 * mark it paid from Billing → Invoices; its owner sees it on Invoices with "Prices include GST"
 * and downloads the PDF. A database seeded before keeps the paid invoice, so the journey picks up
 * from whatever state it finds. Both screens pass axe at 1366 and 360 px, light and dark.
 */

const OPS = "ops@mediease.example";
const CLINIC = "Sample Clinic";

async function signedIn(browser: Browser, who: string, width: number, theme: "light" | "dark"): Promise<Page> {
  const context = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: "light", reducedMotion: "reduce" });
  await context.addInitScript((t) => {
    localStorage.setItem("mediease-theme-pref", t);
    localStorage.setItem("mediease-sidebar", "open");
  }, theme);
  const res = await context.request.post("/api/v1/auth/sign-in", { data: { identifier: who, password: PASSWORD } });
  expect(res.status(), `${who} signs in`).toBe(200);
  return context.newPage();
}

test("M8-P6: ops issue and mark paid Sample Clinic's invoice; its owner sees it and its PDF", async ({ browser }) => {
  test.setTimeout(120_000);
  const ops = await signedIn(browser, OPS, 1366, "light");
  await ops.goto("/ops/invoices");
  await expect(ops.getByRole("heading", { level: 1, name: "Invoices" })).toBeVisible();
  const row = ops.getByRole("button", { name: new RegExp(`^${CLINIC}\\b`) }).first();
  await row.click();
  const inspector = ops.getByRole("complementary", { name: "Selected invoice" });
  await expect(inspector.getByRole("heading", { name: CLINIC, exact: true })).toBeVisible();
  await expect(inspector.getByRole("row", { name: /^Total/ })).toBeVisible();

  // The state is the invoice's own (a fresh seed's draft, or one this journey paid before).
  const state = inspector.locator(".ops-invoice-state");
  await expect(state).toHaveText(/Draft|Issued|Paid/);
  const issue = inspector.getByRole("button", { name: "Issue…" });
  const pay = inspector.getByRole("button", { name: "Mark paid…" });
  if ((await state.textContent()) === "Draft") {
    await issue.click();
    const dialog = ops.getByRole("dialog", { name: `Issue the invoice to ${CLINIC}` });
    await dialog.getByRole("button", { name: "Issue the invoice" }).click();
    await expect(ops.getByText(`Issued the invoice to ${CLINIC}`)).toBeVisible();
    // The inspector reloads with the issued invoice; Mark paid comes with it.
    await expect(pay).toBeVisible();
  }
  if ((await state.textContent()) === "Issued") {
    await pay.click();
    const dialog = ops.getByRole("dialog", { name: /^Mark ME\/\d{4}-\d{2}\/\d{4} paid$/ });
    await dialog.getByLabel(/UPI reference/).fill("UPI-E2E-0001");
    await dialog.getByRole("button", { name: "Mark paid" }).click();
    await expect(ops.getByText(/Marked ME\/.* paid/)).toBeVisible();
  }
  await expect(inspector.getByText(/Paid on .*, UPI ref/)).toBeVisible();
  await ops.context().close();

  const owner = await signedIn(browser, OWNER, 1366, "light");
  await owner.goto("/settings/invoices");
  await expect(owner.getByRole("heading", { level: 1, name: "Invoices" })).toBeVisible();
  const card = owner.getByRole("listitem").filter({ has: owner.getByText(/^Paid on /) }).first();
  await expect(card.getByText("Prices include GST.", { exact: false })).toBeVisible();
  await expect(card.getByText(/UPI ref/)).toBeVisible();
  // The PDF the button opens, fetched as the page does; How to pay shows only when a UPI ID is set.
  const listed = await owner.context().request.get("/api/v1/clinic/invoices");
  const body = (await listed.json()) as { items: { id: string; status: string }[]; payment: { upi_id: string | null } };
  const note = owner.getByRole("note", { name: "How to pay" });
  if (body.payment.upi_id === null) await expect(note).toHaveCount(0);
  else await expect(note).toContainText(body.payment.upi_id);
  const [first] = body.items.filter((i) => i.status === "PAID");
  expect(first, "a paid invoice is listed").toBeDefined();
  const pdf = await owner.context().request.get(`/api/v1/clinic/invoices/${first?.id}/invoice.pdf`);
  expect(pdf.status()).toBe(200);
  expect(pdf.headers()["content-type"]).toContain("application/pdf");
  expect((await pdf.body()).subarray(0, 5).toString()).toBe("%PDF-");
  await owner.context().close();
});

test("M8: Draft a month says why a month in the trial is not drafted", async ({ browser }) => {
  test.setTimeout(90_000);
  // make seed ends the sample clinics' trial on the 10th of last month: three months back is all
  // trial, so there is nothing to charge, on a fresh seed or a run before.
  const ops = await signedIn(browser, OPS, 1366, "light");
  await ops.goto("/ops/invoices");
  await expect(ops.getByRole("heading", { level: 1, name: "Invoices" })).toBeVisible();
  await ops.getByRole("button", { name: "Draft a month" }).click();
  const dialog = ops.getByRole("dialog", { name: "Draft a month" });
  await dialog.getByLabel("Clinic").selectOption({ label: CLINIC });
  const month = dialog.getByLabel("Month");
  await expect(month.locator("option")).toHaveCount(12);
  await month.selectOption({ index: 2 });
  await expectAccessible(ops);
  await dialog.getByRole("button", { name: "Draft the invoice" }).click();
  await expect(dialog.getByRole("alert")).toContainText(`Nothing was drafted. ${CLINIC} already has an open invoice`);
  await dialog.getByRole("button", { name: "Go back" }).click();
  await expect(dialog).toHaveCount(0);
  await ops.context().close();
});

test("M8 credit notes: ops cancel Sample Clinic Two's invoice with a credit note, then draft the month again", async ({ browser }) => {
  test.setTimeout(120_000);
  // make seed drafts last month for Sample Clinic Two. Each run issues that draft (or picks up an
  // issued or paid one), cancels it and drafts the month again, so the next run finds a draft.
  const other = "Sample Clinic Two";
  const ops = await signedIn(browser, OPS, 1366, "light");
  await ops.goto("/ops/invoices");
  await expect(ops.getByRole("heading", { level: 1, name: "Invoices" })).toBeVisible();
  // The clinic's open invoice: not one cancelled or voided by an earlier run.
  await ops.getByRole("button", { name: new RegExp(`^${other}\\b(?!.*(Cancelled|Void))`) }).first().click();
  const inspector = ops.getByRole("complementary", { name: "Selected invoice" });
  await expect(inspector.getByRole("heading", { name: other, exact: true })).toBeVisible();
  const state = inspector.locator(".ops-invoice-state");
  await expect(state).toHaveText(/Draft|Issued|Paid/);
  if ((await state.textContent()) === "Draft") {
    await inspector.getByRole("button", { name: "Issue…" }).click();
    await ops.getByRole("dialog", { name: `Issue the invoice to ${other}` }).getByRole("button", { name: "Issue the invoice" }).click();
    await expect(ops.getByText(`Issued the invoice to ${other}`)).toBeVisible();
  }
  await inspector.getByRole("button", { name: "Cancel with credit note…" }).click();
  const dialog = ops.getByRole("dialog", { name: /^Cancel ME\/\d{4}-\d{2}\/\d{4} with a credit note$/ });
  await expectAccessible(ops);
  await dialog.getByLabel(/Reason/).fill("Charged on the wrong plan");
  await dialog.getByRole("button", { name: "Issue the credit note" }).click();
  await expect(ops.getByText(/Cancelled ME\/.* with a credit note/)).toBeVisible();
  const note = inspector.getByRole("note").filter({ hasText: "Cancelled in full" });
  await expect(note).toContainText(/Cancelled in full by credit note ME\/CN\/\d{4}-\d{2}\/\d{4}/);
  await expect(note).toContainText("Reason: Charged on the wrong plan");
  await expect(inspector.getByRole("button", { name: "Credit note PDF" })).toBeVisible();
  await expectAccessible(ops);

  // The credit note's PDF, fetched as the button does.
  const listed = await ops.context().request.get("/api/v1/ops/invoices");
  const items = ((await listed.json()) as { items: { id: string; clinic_name: string; status: string }[] }).items;
  const cancelled = items.find((i) => i.clinic_name === other && i.status === "CANCELLED");
  expect(cancelled, "the cancelled invoice is listed").toBeDefined();
  const pdf = await ops.context().request.get(`/api/v1/ops/invoices/${cancelled?.id}/credit-note.pdf`);
  expect(pdf.status()).toBe(200);
  expect((await pdf.body()).subarray(0, 5).toString()).toBe("%PDF-");

  // Q-CN-5: the month is free again; the new draft is for the next run.
  await inspector.getByRole("button", { name: "Draft again" }).click();
  // The inspector moves to the new draft.
  await expect(inspector.getByRole("button", { name: "Issue…" })).toBeVisible();
  await expect(state).toHaveText("Draft");
  await ops.context().close();
});

for (const width of [1366, 360] as const) {
  for (const theme of ["light", "dark"] as const) {
    test(`M8-P6: the two invoice screens at ${width} px, ${theme}, fit and pass axe`, async ({ browser }) => {
      test.setTimeout(90_000);
      const ops = await signedIn(browser, OPS, width, theme);
      await ops.goto("/ops/invoices");
      await expect(ops.getByRole("heading", { level: 1, name: "Invoices" })).toBeVisible();
      await ops.waitForLoadState("networkidle");
      await noHorizontalScroll(ops);
      await expectAccessible(ops);
      await ops.context().close();

      const owner = await signedIn(browser, OWNER, width, theme);
      await owner.goto("/settings/invoices");
      await expect(owner.getByRole("heading", { level: 1, name: "Invoices" })).toBeVisible();
      await owner.waitForLoadState("networkidle");
      await noHorizontalScroll(owner);
      await expectAccessible(owner);
      await owner.context().close();
    });
  }
}
