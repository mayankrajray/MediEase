import { expect, test, type Browser, type Page } from "@playwright/test";

import { expectAccessible, firstLoadBytes, noHorizontalScroll, PATIENT_PAGE_BUDGET } from "./portal-support";

/**
 * M10-P4 (issue #106): the patient portal rebuilt to mediease_patient_redesign.html, with the
 * patient `make seed` gives it (seed_portal.py): Neha Kapoor at Gulmohar Family Clinic, five billed
 * visits, a follow-up and an appointment ahead. From 768 px a sidebar replaces the tabs; phones keep
 * the bottom tab bar. Light and dark pass axe, and every screen stays under 300 KB (NFR-02 v1.4).
 */

const EMAIL = "patient@mediease.example";
const PASSWORD = process.env.E2E_PASSWORD ?? "MediEase-demo-2026";
const SCREENS: readonly (readonly [string, string | RegExp])[] = [
  ["/portal", /^Hello, Neha Kapoor/],
  ["/portal/appointments", "My appointments"],
  ["/portal/medicines", "My medicines"],
  ["/portal/prescriptions", "Prescriptions & bills"],
  ["/portal/account", "Account"],
];

/** `theme` is set before every page load; `null` leaves the device's own choice alone. */
async function signedIn(browser: Browser, width: number, theme: "light" | "dark" | null): Promise<Page> {
  const context = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: "light" });
  if (theme !== null) await context.addInitScript((t) => localStorage.setItem("mediease-theme-pref", t), theme);
  const res = await context.request.post("/api/v1/portal/auth/sign-in", { data: { email: EMAIL, password: PASSWORD } });
  expect(res.status(), "the seeded patient signs in").toBe(200);
  return context.newPage();
}

for (const theme of ["light", "dark"] as const) {
  test(`M10-P4: every screen at 1366 px with the sidebar, ${theme}, passes axe`, async ({ browser }) => {
    const page = await signedIn(browser, 1366, theme);
    for (const [path, heading] of SCREENS) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
      if (theme === "dark") await expect(page.locator("html")).toHaveClass(/dark/);
      // One navigation: the sidebar from 768 px, no bottom tabs.
      const nav = page.getByRole("navigation", { name: "Patient app" });
      await expect(nav).toHaveCount(1);
      await expect(nav.getByRole("link", { name: "Prescriptions & bills" })).toBeVisible();
      await noHorizontalScroll(page);
      await expectAccessible(page);
    }
    await page.context().close();
  });
}

test("M10-P4: on a phone the bottom tabs stay, and Home shows the seeded history", async ({ browser }) => {
  const page = await signedIn(browser, 360, "light");
  await page.goto("/portal");
  const tabs = page.getByRole("navigation", { name: "Patient app" });
  await expect(tabs).toHaveCount(1);
  await expect(tabs.getByRole("link", { name: "Prescriptions", exact: true })).toBeVisible();
  await expect(page.getByText("Gulmohar Family Clinic · Patient code")).toBeVisible();
  await expect(page.getByRole("region", { name: "Next appointment" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Your clinic" })).toBeVisible();
  await noHorizontalScroll(page);
  await expectAccessible(page);
  await page.context().close();
});

test("M10-P4: bills say how they were paid, and the reader follows the chosen prescription", async ({ browser }) => {
  const page = await signedIn(browser, 1366, "light");
  await page.goto("/portal/prescriptions");
  const bills = page.getByRole("region", { name: /^Bills \(5\)/ });
  await expect(bills.getByText("Cash + UPI")).toBeVisible();
  await expect(bills.getByText("Card")).toBeVisible();
  await expect(bills.getByText("₹500.00 due")).toBeVisible();
  // Choosing an older prescription changes the reader without leaving the page.
  const rows = page.getByRole("region", { name: "Gulmohar Family Clinic" }).getByRole("link", { name: "Dr. Arjun Sample" });
  await rows.nth(1).click();
  await expect(page).toHaveURL(/\/portal\/prescriptions$/);
  await expect(rows.nth(1)).toHaveAttribute("aria-current", "true");
  await page.context().close();
});

test("M10-P4: the light/dark switch turns the portal dark and remembers it", async ({ browser }) => {
  // No preference written before each load, so the reload shows what the switch saved.
  const page = await signedIn(browser, 1366, null);
  await page.goto("/portal");
  await page.getByRole("button", { name: "Switch to dark mode" }).click();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.reload();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.getByRole("button", { name: "Switch to light mode" }).click();
  await expect(page.locator("html")).not.toHaveClass(/dark/);
  await page.context().close();
});

test("M10-P4 NFR-02: every redesigned screen under 300 KB on a phone", async ({ browser }) => {
  // Five first visits, each in a fresh browser: more than the default 30 s on a busy runner.
  test.setTimeout(120_000);
  const page = await signedIn(browser, 360, "light");
  await page.goto("/portal");
  for (const [path, heading] of SCREENS) {
    const bytes = await firstLoadBytes(browser, page, path, async (p) => {
      await expect(p.getByRole("heading", { level: 1, name: heading })).toBeVisible();
    });
    console.log(`NFR-02 ${path}: ${bytes} bytes`);
    expect(bytes, `NFR-02: ${path} under 300 KB`).toBeLessThan(PATIENT_PAGE_BUDGET);
  }
  await page.context().close();
});
