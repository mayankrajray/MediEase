import { expect, test, type Browser, type Page } from "@playwright/test";

import { expectAccessible, noHorizontalScroll } from "./portal-support";
import { OWNER, PASSWORD } from "./queue-support";

/**
 * M10-P5c (issue #114): the owner's screens rebuilt to mediease_owner_redesign.html, on the clinic
 * `make seed` gives the sample owner (`sample-clinic`, with P5a's and P5b's history). Every screen
 * passes axe at 1366 and 360 px, light and dark, with no sideways scrolling; the sidebar's hubs and
 * their tabs, Today, the audit log's details and the invite dialog behave as the developer chose
 * (Q1-Q7, and Patients and Follow-ups as two links).
 */

const SCREENS: readonly (readonly [string, string | RegExp])[] = [
  ["/today", "Today"],
  ["/queue", /queue/],
  ["/booking-requests", "Booking requests"],
  ["/patients", "Patients"],
  ["/follow-ups", /follow-ups/i],
  ["/bills", "Bills"],
  ["/dues", "Dues"],
  ["/collection", "Collection"],
  ["/team", "Team"],
  ["/settings/schedule", "Schedule"],
  ["/settings/fees", "Fees"],
  ["/settings/listing", "Directory"],
  ["/settings/plan", "Plan"],
  ["/settings/audit", "Audit log"],
  ["/settings/notifications", "Notifications"],
  ["/settings/appearance", "Appearance"],
  ["/assistant", "Assistant"],
];

/** The sample owner, signed in, with the theme and the sidebar set before every page load. */
async function owner(browser: Browser, width: number, theme: "light" | "dark", sidebar = "open"): Promise<Page> {
  const context = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: "light", reducedMotion: "reduce" });
  await context.addInitScript(
    ([t, s]) => {
      localStorage.setItem("mediease-theme-pref", t);
      localStorage.setItem("mediease-sidebar", s);
    },
    [theme, sidebar] as const,
  );
  const res = await context.request.post("/api/v1/auth/sign-in", { data: { identifier: OWNER, password: PASSWORD } });
  expect(res.status(), "the seeded owner signs in").toBe(200);
  return context.newPage();
}

for (const width of [1366, 360] as const) {
  for (const theme of ["light", "dark"] as const) {
    test(`M10-P5c: every owner screen at ${width} px, ${theme}, fits and passes axe`, async ({ browser }) => {
      test.setTimeout(150_000);
      const page = await owner(browser, width, theme);
      for (const [path, heading] of SCREENS) {
        await page.goto(path);
        await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
        if (theme === "dark") await expect(page.locator("html")).toHaveClass(/dark/);
        // Lists fill in after their data arrives; axe checks the page once it has settled.
        await page.waitForLoadState("networkidle");
        await noHorizontalScroll(page);
        await expectAccessible(page);
      }
      await page.context().close();
    });
  }
}

test("M10-P5c: the owner's hubs, each page a tab that keeps its URL", async ({ browser }) => {
  const page = await owner(browser, 1366, "light");
  await page.goto("/dues");
  const nav = page.getByRole("navigation", { name: "Main" });
  await expect(nav.locator(".nav-label")).toHaveText(["Today", "Queue & Requests", "Patients", "Follow-ups", "Billing", "Clinic & Team", "Assistant"]);
  await expect(nav.getByRole("link", { name: /^Billing/ })).toHaveAttribute("aria-current", "page");
  const billing = page.getByRole("navigation", { name: "Billing" });
  await expect(billing.getByRole("link", { name: /^Dues/ })).toHaveAttribute("aria-current", "page");
  await expect(billing.getByRole("link", { name: /^Dues \(₹[\d,]+\)$/ })).toBeVisible();

  // Issue #131 (Q-C1): the hub opens its first tab, Clinic.
  await nav.getByRole("link", { name: "Clinic & Team" }).click();
  await expect(page).toHaveURL(/\/settings\/clinic$/);
  await page.getByRole("navigation", { name: "Clinic & Team" }).getByRole("link", { name: "Fees" }).click();
  await expect(page).toHaveURL(/\/settings\/fees$/);
  await expect(page.getByRole("heading", { level: 1, name: "Fees" })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/settings\/clinic$/);
  await page.context().close();
});

test("M10-P5c: on the collapsed rail the dues are a dot, not an amount over the icon", async ({ browser }) => {
  const page = await owner(browser, 1366, "light", "collapsed");
  await page.goto("/today");
  const billing = page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: /^Billing/ });
  await expect(billing).toHaveAccessibleName(/₹[\d.]+[kL]? owed$/);
  const dot = await billing.locator(".nav-badge").boundingBox();
  expect(dot !== null && dot.width <= 12 && dot.height <= 12, "a small dot").toBe(true);
  await page.context().close();
});

test("M10-P5c: Today puts the queue first, the answer rate with the follow-ups, dues and team side by side", async ({ browser }) => {
  const page = await owner(browser, 1366, "light");
  await page.goto("/today");
  await expect(page.getByRole("navigation", { name: "Quick actions" }).locator(".today-action-title")).toHaveText([
    "See the queue",
    "Invite someone",
    "Schedule settings",
  ]);
  await expect(page.getByRole("region", { name: "Follow-ups and messages" })).toContainText("Answered in time");
  const dues = await page.getByRole("region", { name: "Pending dues" }).boundingBox();
  const team = await page.getByRole("region", { name: "Team members" }).boundingBox();
  expect(dues !== null && team !== null && Math.abs(dues.y - team.y) < 2 && team.x > dues.x, "side by side").toBe(true);
  await page.context().close();
});

test("M10-P5c: the audit log's details name people and show no IDs", async ({ browser }) => {
  const page = await owner(browser, 1366, "light");
  await page.goto("/settings/audit");
  const table = page.getByRole("table", { name: "Audit log entries, newest first" });
  await expect(table.getByRole("row").nth(1)).toBeVisible();
  const details = await table.locator('td[data-label="Details"]').allTextContents();
  expect(details.length).toBeGreaterThan(0);
  for (const text of details) expect(text, "no raw ID in the details").not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}/);
  await page.context().close();
});

test("M10-P5c: Invite someone opens in the middle of the window", async ({ browser }) => {
  const page = await owner(browser, 1366, "light");
  await page.goto("/team");
  await page.getByRole("button", { name: "Invite someone" }).click();
  const dialog = page.getByRole("dialog", { name: "Invite someone" });
  await expect(dialog).toBeVisible();
  const box = await dialog.boundingBox();
  // Centred: as far from the left edge as from the right, give or take a pixel.
  expect(box !== null && Math.abs(box.x - (1366 - box.x - box.width)) <= 2).toBe(true);
  await expectAccessible(page);
  await page.context().close();
});
