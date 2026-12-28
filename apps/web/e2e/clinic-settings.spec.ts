import { expect, test, type Browser, type Page } from "@playwright/test";

import { expectAccessible, noHorizontalScroll } from "./portal-support";
import { OWNER, PASSWORD } from "./queue-support";

/**
 * Issue #131 (FR-ORG-01, FR-ORG-02; Q-C1..4): Sample Clinic's owner opens Clinic & Team → Clinic,
 * changes the city and puts it back, sees the timezone without a field for it, opens Add a doctor
 * and Edit without saving, and tries to deactivate the doctor. With bookings from make seed that
 * is refused with what to do; without, the doctor is reactivated. Every run leaves the clinic as
 * it found it. The page passes axe at 1366 and 360 px, light and dark.
 */

async function signedIn(browser: Browser, width: number, theme: "light" | "dark" = "light"): Promise<Page> {
  const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce" });
  await context.addInitScript((t) => localStorage.setItem("mediease-theme-pref", t), theme);
  const res = await context.request.post("/api/v1/auth/sign-in", { data: { identifier: OWNER, password: PASSWORD } });
  expect(res.status(), "the owner signs in").toBe(200);
  return context.newPage();
}

test("issue #131: the owner edits the clinic's details and manages its doctors", async ({ browser }) => {
  test.setTimeout(120_000);
  const page = await signedIn(browser, 1366);
  await page.goto("/team");
  await page.getByRole("link", { name: "Clinic", exact: true }).click();
  await expect(page).toHaveURL(/\/settings\/clinic$/);
  await expect(page.getByRole("heading", { level: 1, name: "Clinic" })).toBeVisible();

  const form = page.locator("form").filter({ has: page.getByRole("heading", { name: "Details" }) });
  const city = form.getByLabel(/^City/);
  const before = await city.inputValue();
  await expect(form.getByText(/^Timezone:/)).toBeVisible();
  await expect(form.getByLabel(/Timezone/)).toHaveCount(0);
  await city.fill(`${before} East`.trim());
  await form.getByRole("button", { name: "Save details" }).click();
  await expect(page.getByText("The clinic's details are saved.")).toBeVisible();
  await expect(city).toHaveValue(`${before} East`.trim());
  await city.fill(before);
  await form.getByRole("button", { name: "Save details" }).click();
  await expect(form.getByRole("button", { name: "Save details" })).toBeDisabled();
  await expect(city).toHaveValue(before);

  await page.getByRole("button", { name: "Add a doctor" }).click();
  const add = page.getByRole("dialog", { name: "Add a doctor" });
  await add.getByRole("button", { name: "Add the doctor" }).click();
  await expect(add.getByText("Enter the registration number.")).toBeVisible();
  await expectAccessible(page);
  await add.getByRole("button", { name: "Cancel" }).click();

  const doctors = page.getByRole("list", { name: "Doctors" });
  const first = doctors.getByRole("listitem").filter({ has: page.getByRole("button", { name: /^Edit / }) }).first();
  // The Edit button names its doctor ("Edit Dr. A. Sample").
  const name = ((await first.getByRole("button", { name: /^Edit / }).textContent()) ?? "").replace(/^Edit\s*/, "").trim();
  await first.getByRole("button", { name: /^Edit / }).click();
  const edit = page.getByRole("dialog", { name: `Edit ${name}` });
  await edit.getByLabel(/^Registration number/).fill("CHANGED-NOT-SAVED");
  await expect(edit.getByRole("note")).toContainText("checked by MediEase again");
  await edit.getByRole("button", { name: "Cancel" }).click();

  await first.getByRole("button", { name: /^Deactivate…/ }).click();
  const deactivate = page.getByRole("dialog", { name: `Deactivate ${name}?` });
  await deactivate.getByRole("button", { name: "Deactivate" }).click();
  const refused = deactivate.getByRole("alert");
  const done = page.getByText(`${name} is deactivated.`);
  await expect(refused.or(done)).toBeVisible();
  if (await refused.isVisible()) {
    await expect(refused).toContainText(/upcoming booking/);
    await deactivate.getByRole("button", { name: "Close" }).click();
  } else {
    await page.getByRole("button", { name: `Reactivate ${name}` }).click();
    await expect(page.getByText(`${name} is active again.`)).toBeVisible();
  }
  await page.context().close();
});

for (const width of [1366, 360] as const) {
  for (const theme of ["light", "dark"] as const) {
    test(`issue #131: the Clinic page at ${width} px, ${theme}, fits and passes axe`, async ({ browser }) => {
      test.setTimeout(90_000);
      const page = await signedIn(browser, width, theme);
      await page.goto("/settings/clinic");
      await expect(page.getByRole("heading", { level: 1, name: "Clinic" })).toBeVisible();
      await expect(page.getByRole("list", { name: "Doctors" })).toBeVisible();
      await page.waitForLoadState("networkidle");
      await noHorizontalScroll(page);
      await expectAccessible(page);
      await page.context().close();
    });
  }
}
