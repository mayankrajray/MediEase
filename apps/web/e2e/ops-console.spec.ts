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
  await expect(foot.getByText("Sample Ops", { exact: true })).toBeVisible();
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
  await expect(page.locator(".rail-tip")).toContainText("Sample Ops");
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

test("M10-P2c: every ops screen as the mockup draws it, with the seeded history, light and dark", async ({ browser }) => {
  test.setTimeout(180_000);
  const page = await signInOps(browser, 1366, 900);

  // Clinics: the KPIs, the seeded clinics and the selected clinic's inspector.
  await expect(page.getByText("Active clinics", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: /Visits \(last 4 wks\)/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /WhatsApp delivery/ })).toBeVisible();
  const list = page.getByRole("list", { name: "Clinic list" });
  await list.getByRole("button", { name: /Sunrise Care Clinic/ }).click();
  const inspector = page.getByRole("complementary", { name: "Selected clinic" });
  await expect(inspector.getByRole("heading", { name: "Sunrise Care Clinic" })).toBeVisible();
  await expect(inspector.getByRole("button", { name: "Save plan" })).toBeDisabled();
  await page.getByRole("button", { name: "Suspended", exact: true }).click();
  await expect(list.getByRole("button", { name: /Riverbend Health Clinic/ })).toBeVisible();
  await expect(inspector.getByRole("button", { name: "Reactivate" })).toBeVisible();
  await page.getByRole("button", { name: "All", exact: true }).click();
  await inBothThemes(page, () => expectAccessible(page));

  // The Import dialog opens over Clinics and closes with Escape.
  await list.getByRole("button", { name: /Neem Tree Clinic/ }).click();
  await inspector.getByRole("button", { name: "Import patients" }).click();
  const dialog = page.getByRole("dialog", { name: "Import patients" });
  await expect(dialog.getByText("Clinics > Neem Tree Clinic")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Check file" })).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();

  // Clinic usage: tiles, the weekly chart, and a clinic's details.
  await page.getByRole("navigation", { name: "Ops" }).getByRole("link", { name: "Clinic usage" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Visits by week across clinics" })).toBeVisible();
  await expect(page.getByText(/^Peak week: /)).toBeVisible();
  await page.getByRole("button", { name: "Details for Sunrise Care Clinic" }).click();
  await expect(page.getByRole("heading", { name: "Sunrise Care Clinic, week by week" })).toBeVisible();
  await page.getByRole("button", { name: "12 weeks" }).click();
  await expect(page.getByText("Last 12 weeks").first()).toBeVisible();
  await inBothThemes(page, () => expectAccessible(page));

  // Applications: the three queues with their counts.
  await page.getByRole("navigation", { name: "Ops" }).getByRole("link", { name: "Applications" }).click();
  const tabs = page.getByRole("tablist", { name: "Queue" });
  await expect(tabs.getByRole("tab", { name: /^Waiting \d+$/ })).toHaveAttribute("aria-selected", "true");
  await tabs.getByRole("tab", { name: /^Decided \d+$/ }).click();
  await expect(page.getByRole("list", { name: "Decided applications" })).toBeVisible();
  await inBothThemes(page, () => expectAccessible(page));

  // Messaging costs: the tiles and the seeded month.
  await page.getByRole("navigation", { name: "Ops" }).getByRole("link", { name: "Messaging costs" }).click();
  await expect(page.getByText("Billable total (excl. GST)")).toBeVisible();
  await expect(page.getByRole("table", { name: "Messaging costs per clinic and channel" })).toBeVisible();
  await inBothThemes(page, () => expectAccessible(page));

  // Create clinic: the step pills and the live preview following the name.
  await page.getByRole("banner").getByRole("link", { name: "Create clinic" }).click();
  await expect(page.getByRole("list", { name: "Progress" }).getByRole("listitem")).toHaveCount(3);
  await page.getByLabel("Clinic name").fill("Saffron Valley Clinic");
  const preview = page.getByRole("complementary", { name: "Live onboarding preview" });
  await expect(preview.getByText("Saffron Valley Clinic")).toBeVisible();
  await expect(preview.getByText(/\/c\/saffron-valley-clinic$/)).toBeVisible();
  await expect(preview.getByText("SVC-0001")).toBeVisible();
  await inBothThemes(page, () => expectAccessible(page));
  await page.context().close();
});