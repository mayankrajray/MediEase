import { expect, test, type Browser, type Page } from "@playwright/test";

import { expectAccessible, noHorizontalScroll } from "./portal-support";
import { DESK } from "./queue-support";

/**
 * Issue #120 (FR-REM-07): the Follow-ups page's reminder filter, on the clinic `make seed` gives
 * it. The seed leaves follow-ups due with no reminder (seed_desk.py) and one whose reminder failed
 * (seed_doctor.py), so *Failed* and *None* each list rows and only those rows. The API filters
 * before paging, so the page asks it again for each choice.
 */

const PASSWORD = process.env.E2E_PASSWORD ?? "MediEase-demo-2026";

async function desk(browser: Browser, width: number): Promise<Page> {
  const context = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: "light", reducedMotion: "reduce" });
  await context.addInitScript(() => localStorage.setItem("mediease-sidebar", "open"));
  const res = await context.request.post("/api/v1/auth/sign-in", { data: { identifier: DESK, password: PASSWORD } });
  expect(res.status(), "the seeded front desk signs in").toBe(200);
  return context.newPage();
}

/** Choose a reminder filter and wait for the API's answer to it. */
async function choose(page: Page, label: string, value: string): Promise<void> {
  const answer = page.waitForResponse(
    (r) => r.url().includes("/api/v1/follow-ups/pending") && new URL(r.url()).searchParams.get("reminder") === value,
  );
  await page.getByRole("combobox", { name: "Reminder" }).selectOption({ label });
  expect((await answer).status()).toBe(200);
}

for (const width of [1366, 360] as const) {
  test(`#120: at ${width} px the reminder filter lists only matching follow-ups`, async ({ browser }) => {
    test.setTimeout(90_000);
    const page = await desk(browser, width);
    await page.goto("/follow-ups");
    await expect(page.getByRole("heading", { level: 1, name: "Pending follow-ups" })).toBeVisible();
    const reminders = page.locator('td[data-label="Reminder"]');
    await expect(reminders.first()).toBeVisible();

    await choose(page, "Failed", "FAILED");
    await expect(reminders.first()).toBeVisible();
    for (const text of await reminders.allInnerTexts()) expect(text.trim()).toBe("Failed");

    await choose(page, "None", "NONE");
    await expect(page.getByRole("row", { name: /Deepa Nair/ })).toBeVisible();
    for (const text of await reminders.allInnerTexts()) expect(text.trim()).toBe("None");

    await page.waitForLoadState("networkidle");
    await noHorizontalScroll(page);
    await expectAccessible(page);
    await page.context().close();
  });
}
