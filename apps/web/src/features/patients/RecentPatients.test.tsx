import { screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resetRefreshState } from "@/lib/auth/refresh";
import { json, mockApi } from "@/test/api";
import { resetNavigation } from "@/test/navigation";

import { PatientResults } from "./PatientResults";
import { cardNote } from "./RecentPatients";
import { renderInWorkspace, workspaceRoutes } from "./testing";

vi.mock("next/navigation", async () => (await import("@/test/navigation")).nextNavigationMock);

/** M10-P5a (decision D4): the Patients screen opens on who each doctor saw this week. */

/** A follow-up a month from now, so it is still ahead whenever the test runs. */
const AHEAD = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);

const seen = (over: Record<string, unknown>) => ({
  id: "0192f0a0-0000-7000-8000-0000000000a1",
  code: "SC-0201",
  full_name: "Ravi Menon",
  phone_e164: "+919000000201",
  sex: "MALE",
  date_of_birth: null,
  age_years: 52,
  age_is_estimated: true,
  is_minor: false,
  guardian_name: null,
  language: "en",
  whatsapp_consent: true,
  sms_consent: false,
  opted_out: false,
  opted_out_at: null,
  whatsapp_allowed: true,
  sms_allowed: false,
  consent_recorded_at: null,
  consent_recorded_by: null,
  created_at: "2026-10-01T05:00:00+00:00",
  updated_at: "2026-10-01T05:00:00+00:00",
  last_visit_at: "2026-10-18T05:00:00+00:00",
  visits: 1,
  next_follow_up: null,
  due_paise: 0,
  ...over,
});

beforeEach(() => {
  resetNavigation();
  resetRefreshState();
  document.cookie = "me_csrf=csrf-token; path=/";
});

afterEach(() => {
  document.cookie = "me_csrf=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT";
});

describe("this week's patients (M10-P5a)", () => {
  it("groups the cards by doctor, each opening the profile with what to act on", async () => {
    const api = mockApi({
      ...workspaceRoutes,
      "GET /api/v1/patients/recent": () =>
        json(200, {
          days: 7,
          since: "2026-10-13",
          groups: [
            {
              doctor: { id: "d-1", display_name: "Dr Meera Iyer" },
              more: false,
              patients: [
                seen({ due_paise: 50_000, visits: 2 }),
                seen({ id: "0192f0a0-0000-7000-8000-0000000000a2", full_name: "Bina Shah", code: "SC-0202", next_follow_up: AHEAD }),
              ],
            },
            { doctor: { id: "d-2", display_name: "Dr Arun Sample" }, more: true, patients: [seen({ id: "0192f0a0-0000-7000-8000-0000000000a3", full_name: "Chetan Verma" })] },
          ],
        }),
    });
    renderInWorkspace(<PatientResults q="" />);

    const meera = await screen.findByRole("region", { name: /^Dr Meera Iyer/ });
    const ravi = within(meera).getByRole("link", { name: /Ravi Menon/ });
    expect(ravi).toHaveAttribute("href", "/patients/0192f0a0-0000-7000-8000-0000000000a1");
    expect(ravi).toHaveTextContent("SC-0201");
    expect(ravi).toHaveTextContent("₹500.00 due");
    expect(ravi).toHaveTextContent("2 visits");
    expect(within(meera).getByRole("link", { name: /Bina Shah/ })).toHaveTextContent(/Follow-up on \w{3}, \d{1,2} \w{3}/);
    const arun = screen.getByRole("region", { name: /^Dr Arun Sample/ });
    expect(arun).toHaveTextContent("1+ patients");
    expect(arun).toHaveTextContent("find them with the search");
    expect(api.calls.find((c) => c.path === "/api/v1/patients/recent")?.search.get("days")).toBe("7");
  });

  it("a follow-up due outranks dues, dues outrank one ahead, else when they were seen", () => {
    const base = { last_visit_at: "2026-10-18T05:00:00+00:00", due_paise: 0, next_follow_up: null };
    const zone = "Asia/Kolkata";
    expect(cardNote({ ...base, next_follow_up: "2026-10-19", due_paise: 100 }, "2026-10-20", zone).text).toBe("Follow-up due Mon, 19 Oct");
    expect(cardNote({ ...base, next_follow_up: "2026-10-25", due_paise: 30_000 }, "2026-10-20", zone).text).toBe("₹300.00 due");
    expect(cardNote({ ...base, next_follow_up: "2026-10-25" }, "2026-10-20", zone).text).toBe("Follow-up on Sun, 25 Oct");
    expect(cardNote(base, "2026-10-20", zone).text).toMatch(/^Last seen Sun, 18 Oct, 10:30/);
  });
});
