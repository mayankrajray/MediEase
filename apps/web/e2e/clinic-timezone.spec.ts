import { expect, test } from "@playwright/test";

import { expectAccessible } from "./portal-support";
import { PASSWORD } from "./queue-support";

/**
 * Issue #133 (Q-T1..4): ops change Sample Clinic Two's timezone from the clinic inspector. With
 * bookings from make seed the change is refused with the count; without, it is changed to
 * Asia/Dubai and back, so every run leaves the clinic as it found it. The dialog passes axe.
 */

const OPS = "ops@mediease.example";
const CLINIC = "Sample Clinic Two";

test("issue #133: ops change a clinic's timezone, or are told why not", async ({ browser }) => {
  test.setTimeout(120_000);
  const context = await browser.newContext({ viewport: { width: 1366, height: 900 }, reducedMotion: "reduce" });
  const res = await context.request.post("/api/v1/auth/sign-in", { data: { identifier: OPS, password: PASSWORD } });
  expect(res.status(), "ops signs in").toBe(200);
  const page = await context.newPage();
  await page.goto("/ops");
  await page.getByRole("list", { name: "Clinic list" }).getByRole("button", { name: new RegExp(`^${CLINIC}\\b`) }).first().click();
  const inspector = page.getByRole("complementary", { name: "Selected clinic" });
  await expect(inspector.getByRole("heading", { name: CLINIC, exact: true })).toBeVisible();
  await expect(inspector.getByText("Asia/Kolkata")).toBeVisible();

  await inspector.getByRole("button", { name: "Change… the timezone" }).click();
  const dialog = page.getByRole("dialog", { name: "Change the timezone" });
  await expect(dialog.getByRole("button", { name: "Change the timezone" })).toBeDisabled();
  await dialog.getByLabel("Timezone").selectOption("Asia/Dubai");
  await expectAccessible(page);
  await dialog.getByRole("button", { name: "Change the timezone" }).click();

  const refused = dialog.getByRole("alert");
  const changed = page.getByText(`${CLINIC} now runs on Asia/Dubai`);
  await expect(refused.or(changed)).toBeVisible();
  if (await refused.isVisible()) {
    await expect(refused).toContainText(/upcoming booking/);
    await dialog.getByRole("button", { name: "Go back" }).click();
    await expect(inspector.getByText("Asia/Kolkata")).toBeVisible();
  } else {
    await expect(inspector.getByText("Asia/Dubai")).toBeVisible();
    // Put it back.
    await inspector.getByRole("button", { name: "Change… the timezone" }).click();
    await page.getByRole("dialog", { name: "Change the timezone" }).getByLabel("Timezone").selectOption("Asia/Kolkata");
    await page.getByRole("dialog", { name: "Change the timezone" }).getByRole("button", { name: "Change the timezone" }).click();
    await expect(page.getByText(`${CLINIC} now runs on Asia/Kolkata`)).toBeVisible();
    await expect(inspector.getByText("Asia/Kolkata")).toBeVisible();
  }
  await context.close();
});
