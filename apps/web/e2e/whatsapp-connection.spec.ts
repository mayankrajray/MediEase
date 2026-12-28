import { expect, test, type APIRequestContext } from "@playwright/test";

import { expectAccessible } from "./portal-support";
import { PASSWORD } from "./queue-support";

/**
 * M8-P1 (issue #122; FR-BIL-WA-01; Q1, Q-P1-3, Q-P1-8): ops connect Sample Clinic Two's own
 * WhatsApp number from the clinic inspector, with synthetic details. The stack runs messaging as
 * the console, which checks nothing with Meta (Q-P1-8), so the number shows as a test number. The
 * secrets are never shown again; Disconnect puts the clinic back on MediEase's number, so the
 * journey can run again. The dialog and both states pass axe.
 */

const OPS = "ops@mediease.example";
const CLINIC = "Sample Clinic Two";

test("M8-P1: ops connect and disconnect a clinic's own WhatsApp number", async ({ browser }) => {
  test.setTimeout(120_000);
  const context = await browser.newContext({ viewport: { width: 1366, height: 900 }, reducedMotion: "reduce" });
  const res = await context.request.post("/api/v1/auth/sign-in", { data: { identifier: OPS, password: PASSWORD } });
  expect(res.status(), "ops signs in").toBe(200);
  const page = await context.newPage();
  await page.goto("/ops");
  await expect(page.getByRole("heading", { level: 1, name: "Clinics" })).toBeVisible();
  await page.getByRole("list", { name: "Clinic list" }).getByRole("button", { name: new RegExp(`^${CLINIC}\\b`) }).first().click();
  const inspector = page.getByRole("complementary", { name: "Selected clinic" });
  await expect(inspector.getByRole("heading", { name: CLINIC, exact: true })).toBeVisible();
  const section = inspector.getByRole("group", { name: "WhatsApp number" });

  // A run stopped half-way may have left it connected: start from MediEase's number.
  const disconnect = section.getByRole("button", { name: "Disconnect…" });
  if (await section.getByRole("button", { name: "Replace…" }).isVisible()) {
    await disconnect.click();
    await page.getByRole("dialog", { name: "Disconnect the WhatsApp number" }).getByRole("button", { name: "Disconnect" }).click();
  }
  await expect(section.getByText(/Sends from MediEase's number/)).toBeVisible();

  await section.getByRole("button", { name: "Connect…" }).click();
  const dialog = page.getByRole("dialog", { name: "Connect a WhatsApp number" });
  await dialog.getByRole("button", { name: "Check and connect" }).click();
  await expect(dialog.getByText("Enter the phone number id.")).toBeVisible();
  await dialog.getByLabel(/Phone number ID/).fill("106540352242922");
  await dialog.getByLabel(/WhatsApp Business account ID/).fill("102290129340398");
  await dialog.getByLabel(/Access token/).fill("EAAG-synthetic-e2e-token-0123456789");
  await dialog.getByLabel(/App secret/).fill("synthetic-e2e-app-secret-01");
  await dialog.getByRole("checkbox").check();
  await expectAccessible(page);
  await dialog.getByRole("button", { name: "Check and connect" }).click();

  // With real Meta behind the stack (MESSAGING_PROVIDER not console), the synthetic token is
  // refused: then the journey checks that nothing was saved, and stops there.
  const connected = page.getByText(`Connected Test number …2922 for ${CLINIC}`);
  const refused = dialog.getByRole("alert");
  await expect(connected.or(refused)).toBeVisible();
  if (await refused.isVisible()) {
    await expect(refused).toContainText("Meta did not accept these details");
    await dialog.getByRole("button", { name: "Go back" }).click();
    await expect(section.getByText(/Sends from MediEase's number/)).toBeVisible();
    await context.close();
    return;
  }
  await expect(connected).toBeVisible();
  await expect(section.getByText("Test number …2922")).toBeVisible();
  await expect(section.getByText("Sending")).toBeVisible();
  // The secrets never come back.
  const body = await (await context.request.get(`/api/v1/ops/clinics/${await clinicId(context.request)}/whatsapp`)).text();
  expect(body).not.toContain("EAAG-synthetic-e2e-token");
  expect(body).not.toContain("synthetic-e2e-app-secret");
  await expectAccessible(page);

  await disconnect.click();
  await page.getByRole("dialog", { name: "Disconnect the WhatsApp number" }).getByRole("button", { name: "Disconnect" }).click();
  await expect(section.getByText(/Sends from MediEase's number/)).toBeVisible();
  await context.close();
});

async function clinicId(request: APIRequestContext): Promise<string> {
  const clinics = (await (await request.get("/api/v1/ops/clinics")).json()) as { items: { id: string; name: string }[] };
  const found = clinics.items.find((c) => c.name === CLINIC);
  expect(found, `${CLINIC} is seeded`).toBeDefined();
  return found?.id ?? "";
}
