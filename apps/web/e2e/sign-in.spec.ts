import { expect, test, type Browser, type Page } from "@playwright/test";

import { expectAccessible, firstLoadBytes, noHorizontalScroll, PATIENT_PAGE_BUDGET } from "./portal-support";

/**
 * M10-P3 (issue #104): one sign-in for staff and patients, built to
 * mediease_unified_signin_redesign.html. Staff and patients keep their own forms and sessions
 * (ADR-0015); the Patient tab is `/sign-in?role=patient` and the old `/portal/sign-in` forwards
 * there. Patient pages stay under 300 KB on a phone (NFR-02).
 */

const BUDGET = PATIENT_PAGE_BUDGET;

async function weigh(browser: Browser, page: Page, path: string, heading: string) {
  const bytes = await firstLoadBytes(browser, page, path, async (p) => {
    await expect(p.getByRole("heading", { level: 1, name: heading })).toBeAttached();
  });
  console.log(`NFR-02 ${path}: ${bytes} bytes`);
  expect(bytes, `NFR-02: ${path} under 300 KB`).toBeLessThan(BUDGET);
}

for (const width of [1366, 360]) {
  test(`M10-P3: both tabs at ${width} px, switched by the Clinic staff | Patient links, pass axe`, async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width, height: 900 } });
    const page = await context.newPage();

    await page.goto("/sign-in");
    const tabs = page.getByRole("navigation", { name: "Account type" });
    await expect(tabs.getByRole("link", { name: "Clinic staff" })).toHaveAttribute("aria-current", "page");
    await expect(page.getByLabel("Email or phone number")).toBeVisible();
    await expect(page.getByRole("link", { name: "Sign in with Google" })).toBeVisible();
    // The carousel shows from 768 px only, opening on MediEase.
    const carousel = page.getByRole("region", { name: "Highlights" });
    if (width >= 768) {
      await expect(carousel.getByText("MediEase", { exact: true })).toBeVisible();
      await expect(carousel.getByRole("button", { name: "Pause auto-slide" })).toBeVisible();
    } else {
      await expect(carousel).toBeHidden();
    }
    await noHorizontalScroll(page);
    await expectAccessible(page);

    await tabs.getByRole("link", { name: "Patient" }).click();
    await expect(page).toHaveURL(/\/sign-in\?role=patient$/);
    await expect(page.getByRole("navigation", { name: "Account type" }).getByRole("link", { name: "Patient" })).toHaveAttribute("aria-current", "page");
    await expect(page.getByLabel("Email", { exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "Continue with Google" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Create an account" })).toBeVisible();
    await noHorizontalScroll(page);
    await expectAccessible(page);
    await context.close();
  });
}

test("M10-P3: the patient tab in Hindi, and back to the staff tab in English", async ({ page }) => {
  await page.goto("/sign-in?role=patient");
  await page.getByRole("button", { name: "हिन्दी में देखें (view in Hindi)" }).click();
  await expect(page.getByRole("link", { name: "Google से जारी रखें" })).toBeVisible();
  await expect(page.getByRole("link", { name: "मरीज़" })).toHaveAttribute("aria-current", "page");
  await expectAccessible(page);

  // The staff tab stays English (developer, 24 Dec 2026), with no language switch.
  await page.getByRole("link", { name: "क्लिनिक स्टाफ" }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(page.getByLabel("Email or phone number")).toBeVisible();
  await expect(page.getByRole("button", { name: /view in/ })).toHaveCount(0);

  // Leave the next test in English.
  await page.goto("/sign-in?role=patient");
  await page.getByRole("button", { name: "View in English (अंग्रेज़ी में देखें)" }).click();
  await expect(page.getByRole("link", { name: "Continue with Google" })).toBeVisible();
});

test("M10-P3: the old patient address forwards to the tab with next and reason", async ({ page }) => {
  await page.goto("/portal/sign-in?next=%2Fportal%2Fappointments&reason=session_ended");
  await expect(page).toHaveURL(/\/sign-in\?.*role=patient/);
  const url = new URL(page.url());
  expect(url.searchParams.get("next")).toBe("/portal/appointments");
  expect(url.searchParams.get("reason")).toBe("session_ended");
  await expect(page.getByRole("status")).toBeVisible();
});

test("M10-P3 NFR-02: the patient tab and the other patient sign-in pages under 300 KB on a phone", async ({ page, browser }) => {
  await page.goto("/");
  await weigh(browser, page, "/sign-in?role=patient", "Sign in to your health account");
  await weigh(browser, page, "/portal/sign-up", "Create your health account");
});

test("M10-P3: the landing's sign-in links open the right tab", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("navigation", { name: "MediEase" }).getByRole("link", { name: "Sign in", exact: true })).toHaveAttribute("href", "/sign-in");
  await expect(page.getByRole("link", { name: /Sign in to the patient app/ })).toHaveAttribute("href", "/sign-in?role=patient");
});

test("M10-P3: Forgot password opens a dialog on each tab; Escape closes it and focus returns", async ({ page }) => {
  // Once hydrated: before that the link is a plain link to the forgot-password page.
  await page.goto("/sign-in", { waitUntil: "networkidle" });
  await page.getByLabel("Email or phone number").fill("nobody@clinic.example");
  const link = page.getByRole("link", { name: "Forgot password?" });
  await link.click();
  const dialog = page.getByRole("dialog", { name: "Reset password" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel("Email address")).toHaveValue("nobody@clinic.example");
  await expect(dialog.getByLabel("Email address")).toBeFocused();
  await expectAccessible(page);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(link).toBeFocused();

  // The patient tab asks the portal; the answer is the same whether or not the account exists.
  await page.goto("/sign-in?role=patient", { waitUntil: "networkidle" });
  await page.getByRole("link", { name: "Forgot password?" }).click();
  const patient = page.getByRole("dialog", { name: "Reset password" });
  await patient.getByLabel("Email address").fill(`nobody.${Date.now()}@example.test`);
  await patient.getByRole("button", { name: "Send reset link" }).click();
  await expect(patient.getByRole("status")).toContainText("If an account uses that email");
});