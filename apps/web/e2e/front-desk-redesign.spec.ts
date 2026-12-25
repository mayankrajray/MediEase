import { expect, test, type Browser, type Page } from "@playwright/test";

import { expectAccessible, noHorizontalScroll } from "./portal-support";
import { DESK } from "./queue-support";

/**
 * M10-P5a (issue #108): the front desk rebuilt to mediease_front_desk_redesign.html, on the clinic
 * `make seed` gives it (seed_desk.py): `sample-clinic` with six weeks of visits, bills paid and due,
 * follow-ups due and a queue for today. Every screen passes axe at 1366 and 360 px, light and dark,
 * with no sideways scrolling; the frame's badges, the profile card and the dialogs behave as the
 * mockup draws them; phones keep the menu drawer (decision D5).
 */

const PASSWORD = process.env.E2E_PASSWORD ?? "MediEase-demo-2026";
const SCREENS: readonly (readonly [string, string | RegExp])[] = [
  ["/today", "Today"],
  ["/queue", /queue/],
  ["/booking-requests", "Booking requests"],
  ["/patients", "Patients"],
  ["/follow-ups", "Pending follow-ups"],
  ["/bills", "Bills"],
  ["/dues", "Dues"],
  ["/collection", "Collection"],
  ["/assistant", "Assistant"],
  ["/settings/notifications", "Notifications"],
];

/** The front desk, signed in, with `theme` set before every page load. */
async function desk(browser: Browser, width: number, theme: "light" | "dark"): Promise<Page> {
  const context = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: "light", reducedMotion: "reduce" });
  await context.addInitScript((t) => {
    localStorage.setItem("mediease-theme-pref", t);
    localStorage.setItem("mediease-sidebar", "open");
  }, theme);
  const res = await context.request.post("/api/v1/auth/sign-in", { data: { identifier: DESK, password: PASSWORD } });
  expect(res.status(), "the seeded front desk signs in").toBe(200);
  return context.newPage();
}

for (const width of [1366, 360] as const) {
  for (const theme of ["light", "dark"] as const) {
    test(`M10-P5a: every front desk screen at ${width} px, ${theme}, fits and passes axe`, async ({ browser }) => {
      test.setTimeout(120_000);
      const page = await desk(browser, width, theme);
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

test("M10-P5a: the frame has the search, Register patient, the badges and the profile card", async ({ browser }) => {
  const page = await desk(browser, 1366, "light");
  await page.goto("/today");
  const header = page.getByRole("banner");
  await expect(header.getByRole("combobox", { name: "Find a patient" })).toBeVisible();
  await expect(header.getByRole("button", { name: "Register patient" })).toBeVisible();

  // The seed leaves follow-ups due and dues owed, so those badges always show.
  const nav = page.getByRole("navigation", { name: "Main" });
  await expect(nav.getByRole("link", { name: /^Follow-ups\s*, \d+ due$/ })).toBeVisible();
  await expect(nav.getByRole("link", { name: /^Dues\s*, ₹[\d.]+[kL]? owed$/ })).toBeVisible();

  const foot = page.locator(".sidebar-foot");
  await expect(foot.getByText("Sample Front Desk")).toBeVisible();
  await expect(foot.getByText("Front desk · Sample Clinic")).toBeVisible();
  await expect(foot.getByText(/ · Asia\/Kolkata$/)).toBeVisible();
  await expect(header.getByRole("button", { name: "Sign out" })).toBeHidden();
  await page.context().close();
});

test("M10-P5a: Today, Patients and Dues show the seeded clinic", async ({ browser }) => {
  const page = await desk(browser, 1366, "light");
  await page.goto("/today");
  await expect(page.getByRole("navigation", { name: "Quick actions" }).getByRole("link", { name: /^Book an appointment/ })).toBeVisible();
  const dues = page.getByRole("region", { name: "Pending dues" });
  await expect(dues).toContainText(/\d+ patients? owes? across \d+ bills?/);
  await dues.getByRole("link").click();
  await expect(page).toHaveURL(/\/dues$/);
  await expect(page.getByRole("table", { name: "Patients who owe the clinic" }).getByRole("link", { name: /Hemant Kulkarni/ })).toBeVisible();

  await page.goto("/patients");
  const doctor = page.getByRole("region", { name: /^Dr\. Sample Doctor/ });
  await expect(doctor.getByRole("link", { name: /Hemant Kulkarni/ })).toContainText("due");
  await page.getByRole("searchbox", { name: "Search patients" }).fill("Ravi");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/patients\?q=Ravi$/);
  await expect(page.getByRole("table").getByRole("link", { name: "Ravi Menon" })).toBeVisible();
  await page.context().close();
});

test("M10-P5a: Book and Register patient open in the middle of the window; phones keep the drawer", async ({ browser }) => {
  const wide = await desk(browser, 1366, "light");
  await wide.goto("/queue");
  await wide.getByRole("button", { name: "Book", exact: true }).click();
  const book = wide.getByRole("dialog", { name: "Book appointment" });
  await expect(book).toBeVisible();
  const box = await book.boundingBox();
  expect(box, "the sheet is on screen").not.toBeNull();
  // Centred: as far from the left edge as from the right, give or take a pixel.
  expect(Math.abs((box?.x ?? 0) - (1366 - (box?.x ?? 0) - (box?.width ?? 0)))).toBeLessThanOrEqual(2);
  await wide.keyboard.press("Escape");
  await wide.getByRole("banner").getByRole("button", { name: "Register patient" }).click();
  await expect(wide.getByRole("dialog", { name: "Register patient" })).toBeVisible();
  await expectAccessible(wide);
  await wide.context().close();

  const phone = await desk(browser, 360, "light");
  await phone.goto("/today");
  await expect(phone.getByRole("navigation", { name: "Main" })).toBeHidden();
  await phone.getByRole("banner").getByRole("button", { name: "Menu" }).click();
  await expect(phone.getByRole("dialog", { name: "Menu" }).getByRole("link", { name: /^Today/ })).toHaveAttribute("aria-current", "page");
  await phone.context().close();
});
