import { expect, test, type Browser, type Page } from "@playwright/test";

import { expectAccessible, noHorizontalScroll } from "./portal-support";
import { PASSWORD } from "./queue-support";

/**
 * M10-P2c (issue #102; plan in docs/milestones/M10-frontend-polish.md, AC1-AC8): the seeded ops
 * user sees the console's nav in groups, who is signed in at the foot of the sidebar, Create
 * clinic in the header; collapsed, the rail keeps the initials and a Sign out icon that names
 * itself; on a phone the drawer holds Sign out. Every state passes axe, light and dark.
 */

const OPS = "ops@mediease.example";
const THEME_KEY = "mediease-theme-pref";

async function signInOps(browser: Browser, width: number, height: number): Promise<Page> {
  const page = await (await browser.newContext({ viewport: { width, height } })).newPage();
  await page.goto("/sign-in");
  await page.getByLabel("Email or phone number").fill(OPS);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/ops$/);
  return page;
}

async function inBothThemes(page: Page, check: () => Promise<void>): Promise<void> {
  for (const theme of ["light", "dark"]) {
    await page.evaluate(([key, value]) => window.localStorage.setItem(key as string, value as string), [THEME_KEY, theme]);
    await page.reload();
    await expect(page.locator("html")).toHaveClass(theme === "dark" ? /\bdark\b/ : /^(?!.*\bdark\b).*$/);
    await check();
  }
}

test("M10-P2c: the ops frame at 1366 px, open and collapsed, light and dark", async ({ browser }) => {
  const page = await signInOps(browser, 1366, 768);
  const nav = page.getByRole("navigation", { name: "Ops" });
  const foot = page.locator(".sidebar-foot");

  // AC1: the groups, and the console's home link says Clinics.
  await expect(nav.getByText("Clinics", { exact: true }).first()).toBeVisible();
  await expect(nav.getByText("Telemetry", { exact: true })).toBeVisible();
  await expect(nav.getByText("Settings", { exact: true })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Clinics" })).toHaveAttribute("aria-current", "page");
  await nav.getByRole("link", { name: "Clinic usage" }).click();
  await expect(page).toHaveURL(/\/ops\/usage$/);
  await expect(nav.getByRole("link", { name: "Clinic usage" })).toHaveAttribute("aria-current", "page");
  await nav.getByRole("link", { name: "Clinics" }).click();
  await expect(page).toHaveURL(/\/ops$/);

  // AC3: who is signed in, at the foot; the header does not repeat it from lg up.
  await expect(foot.getByText("MediEase Ops", { exact: true })).toBeVisible();
  await expect(foot.getByRole("button", { name: "Sign out" })).toBeVisible();
  await expect(page.getByRole("banner").getByRole("button", { name: "Sign out" })).toBeHidden();

  // AC6: Create clinic in the header opens the wizard.
  await page.getByRole("banner").getByRole("link", { name: "Create clinic" }).click();
  await expect(page).toHaveURL(/\/ops\/clinics\/new$/);
  await expect(page.getByRole("banner").getByRole("link", { name: "Create clinic" })).toHaveCount(0);
  await page.goto("/ops");

  // AC8: axe, open, both themes.
  await inBothThemes(page, () => expectAccessible(page));

  // AC4: collapsed, the initials and the Sign out icon, each named in the bubble.
  await page.getByRole("button", { name: "Hide the sidebar" }).click();
  await expect(page.locator(".app-sidebar")).toHaveCSS("width", "64px");
  const icon = foot.getByRole("button", { name: "Sign out" });
  await expect(icon).toBeVisible();
  await icon.hover();
  await expect(page.locator(".rail-tip")).toHaveText("Sign out");
  await nav.getByRole("link", { name: "Messaging costs" }).hover();
  await expect(page.locator(".rail-tip")).toHaveText("Messaging costs");
  await foot.locator(".ops-profile-who").hover();
  await expect(page.locator(".rail-tip")).toContainText("MediEase Ops");
  await page.mouse.move(900, 400);
  await inBothThemes(page, () => expectAccessible(page));

  // Signing out from the rail ends the session.
  await icon.click();
  await expect(page).toHaveURL(/\/sign-in/);
  await page.context().close();
});

test("M10-P2c: on a phone the header and the Menu drawer keep Sign out", async ({ browser }) => {
  const page = await signInOps(browser, 360, 740);

  // AC5: no sideways scroll; the sidebar (and its foot) is not shown below lg.
  await noHorizontalScroll(page);
  await expect(page.locator(".sidebar-foot")).toBeHidden();
  await page.getByRole("button", { name: "Menu" }).click();
  const drawer = page.getByRole("dialog", { name: "Menu" });
  await expect(drawer.getByRole("link", { name: "Appearance" })).toBeVisible();
  await expect(drawer.getByRole("button", { name: "Sign out" })).toBeVisible();
  await expectAccessible(page);
  await page.context().close();
});
