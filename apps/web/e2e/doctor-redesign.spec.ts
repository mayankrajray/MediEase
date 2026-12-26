import { expect, test, type Browser, type Page } from "@playwright/test";

import { expectAccessible, noHorizontalScroll } from "./portal-support";
import { DOCTOR, PASSWORD } from "./queue-support";

/**
 * M10-P5b (issue #110): the doctor's screens rebuilt to mediease_doctor_redesign.html, on what
 * `make seed` gives the sample doctor at `sample-clinic`: the front desk history (seed_desk.py) and
 * one locked consultation, Kiran Joshi's (seed_doctor.py). Every screen passes axe at 1366 and
 * 360 px, light and dark, with no sideways scrolling; Today, My patients, the consultation, My bills
 * and the assistant behave as the mockup draws them, with the developer's answers to Q1-Q7.
 */

const SCREENS: readonly (readonly [string, string | RegExp])[] = [
  ["/today", "Today"],
  ["/queue", /queue/],
  ["/my-patients", "My patients"],
  ["/follow-ups", /follow-ups/i],
  ["/my-schedule", "My schedule"],
  ["/bills", "My bills"],
  ["/assistant", "Assistant"],
  ["/settings/notifications", "Notifications"],
];

interface Doctor {
  readonly page: Page;
  /** The seeded locked consultation (Kiran Joshi's latest visit). */
  readonly locked: string;
}

/** The sample doctor, signed in at Sample Clinic (they also work at Sample Clinic Two). */
async function doctor(browser: Browser, width: number, theme: "light" | "dark"): Promise<Doctor> {
  const context = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: "light", reducedMotion: "reduce" });
  const res = await context.request.post("/api/v1/auth/sign-in", { data: { identifier: DOCTOR, password: PASSWORD } });
  expect(res.status(), "the seeded doctor signs in").toBe(200);
  const me = (await (await context.request.get("/api/v1/me")).json()) as { memberships: { clinic_id: string; clinic_name: string }[] };
  const clinic = me.memberships.find((m) => m.clinic_name === "Sample Clinic")?.clinic_id ?? "";
  const headers = { "X-Clinic-ID": clinic };
  const mine = (await (await context.request.get("/api/v1/my-patients?q=Kiran", { headers })).json()) as { items: { id: string }[] };
  const kiran = mine.items[0]?.id ?? "";
  expect(kiran, "the seed gives the doctor Kiran Joshi (seed_doctor.py)").not.toBe("");
  const visits = (await (await context.request.get(`/api/v1/patients/${kiran}/visits`, { headers })).json()) as { items: { id: string }[] };
  await context.addInitScript(
    ([id, t]) => {
      localStorage.setItem("mediease.clinic_id", id);
      localStorage.setItem("mediease-theme-pref", t);
      localStorage.setItem("mediease-sidebar", "open");
    },
    [clinic, theme] as const,
  );
  return { page: await context.newPage(), locked: visits.items[0]?.id ?? "" };
}

for (const width of [1366, 360] as const) {
  for (const theme of ["light", "dark"] as const) {
    test(`M10-P5b: every doctor screen at ${width} px, ${theme}, fits and passes axe`, async ({ browser }) => {
      test.setTimeout(120_000);
      const { page, locked } = await doctor(browser, width, theme);
      for (const [path, heading] of [...SCREENS, [`/visits/${locked}`, "Kiran Joshi"] as const]) {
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

test("M10-P5b: Today carries the doctor's figures, the views switch by the title and the last consultation", async ({ browser }) => {
  const { page } = await doctor(browser, 1366, "light");
  await page.goto("/today");
  const quick = page.getByRole("navigation", { name: "Quick actions" });
  await expect(quick.getByRole("link", { name: /^My patients/ })).toContainText(/\d+ patients? seen · latest first/);
  await expect(quick.getByRole("link", { name: /^My follow-ups/ })).toContainText(/overdue|None overdue/);
  await expect(page.getByRole("tablist", { name: "Views of the day" })).toBeVisible();
  // Who and when only (Q3): a first name and a code, never a diagnosis.
  const last = page.getByRole("region", { name: "Last consultation" });
  await expect(last).toContainText(/Completed/);
  await last.getByRole("link", { name: /^Open: .+'s consultation$/ }).click();
  await expect(page).toHaveURL(/\/visits\//);
  await page.context().close();
});

test("M10-P5b: My patients shows the total, searches and opens a record", async ({ browser }) => {
  const { page } = await doctor(browser, 1366, "light");
  await page.goto("/my-patients");
  await expect(page.getByText(/latest visit first \(\d+ total\)\.$/)).toBeVisible();
  await expect(page.getByRole("main").getByRole("button", { name: "Register", exact: true })).toBeVisible();
  const box = page.getByLabel("Find one of my patients");
  await box.fill("Kiran");
  await box.press("Enter");
  await expect(page.getByText(/latest visit first \(1 match\)\.$/)).toBeVisible();
  await page.getByRole("link", { name: "Open Kiran Joshi's record" }).click();
  await expect(page).toHaveURL(/\/patients\//);
  await page.context().close();
});

test("M10-P5b: the locked consultation reads as the mockup's cards", async ({ browser }) => {
  const { page, locked } = await doctor(browser, 1366, "light");
  await page.goto(`/visits/${locked}`);
  await expect(page.getByText("Completed · locked")).toBeVisible();
  const notes = page.getByRole("region", { name: "Clinical notes and vitals" });
  await expect(notes.getByRole("definition").filter({ hasText: "128 mmHg" })).toBeVisible();
  // Q6: consent read-only, with the number to call; the header does not show the phone.
  const consent = page.getByRole("region", { name: "Messages consent" });
  await expect(consent).toContainText("Allowed: WhatsApp");
  await expect(consent.getByRole("link", { name: /^\+91 \d{5} \d{5}$/ })).toHaveAttribute("href", /^tel:\+91\d{10}$/);
  await expect(consent.getByRole("button")).toHaveCount(0);
  await expect(page.getByRole("region", { name: /^Prescription issued/ })).toContainText("Failed");
  // Addenda beside Reports at this width.
  const addenda = await page.getByRole("region", { name: "Addenda" }).boundingBox();
  const reports = await page.getByRole("region", { name: "Reports" }).boundingBox();
  expect(addenda !== null && reports !== null && Math.abs(addenda.y - reports.y) < 2 && reports.x > addenda.x).toBe(true);
  await page.context().close();
});

test("M10-P5b: My bills has no Doctor column; the assistant's prompt fills the message box", async ({ browser }) => {
  const { page } = await doctor(browser, 1366, "light");
  await page.goto("/bills");
  const table = page.getByRole("table", { name: "My bills" });
  await expect(table).toBeVisible();
  await expect(table.getByRole("columnheader", { name: "Doctor" })).toHaveCount(0);

  await page.goto("/assistant");
  await page.getByRole("group", { name: "Quick prompts" }).getByRole("button", { name: "Show today's queue" }).click();
  await expect(page.getByLabel("Message")).toHaveValue("Show today's queue");
  await page.context().close();
});
