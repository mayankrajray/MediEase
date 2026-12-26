import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CLINIC_A, membership, person } from "@/features/auth/testing";
import { renderInWorkspace, workspaceRoutes } from "@/features/patients/testing";
import { resetRefreshState } from "@/lib/auth/refresh";
import { apiError, json, mockApi } from "@/test/api";
import { resetNavigation } from "@/test/navigation";

import { TodayDashboard } from "./TodayDashboard";
import { DOCTOR_ID, todayOf, weekOf } from "./testing";

vi.mock("next/navigation", async () => (await import("@/test/navigation")).nextNavigationMock);

const URL = "GET /api/v1/dashboard/today";
const owner = membership(CLINIC_A, "Alpha Clinic", "OWNER", {
  permissions: ["CLINIC_VIEW", "DOCTORS_VIEW", "PATIENTS_MANAGE", "USAGE_METRICS_VIEW"],
});
const doctorMember = membership(CLINIC_A, "Alpha Clinic", "DOCTOR", {
  permissions: ["CLINIC_VIEW", "DOCTORS_VIEW", "PATIENTS_MANAGE", "USAGE_METRICS_VIEW", "CLINICAL_WRITE"],
});

beforeEach(() => {
  resetNavigation();
  resetRefreshState();
  window.history.replaceState(null, "", "/today");
  document.cookie = "me_csrf=csrf-token; path=/";
});

afterEach(() => {
  document.cookie = "me_csrf=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT";
});

async function shown() {
  return screen.findByRole("heading", { level: 1, name: "Today" }).then(async () => {
    await screen.findByRole("list", { name: "Today's appointments" });
  });
}

describe("Today (M6-P1)", () => {
  it("decision 5A: front desk sees the clinic's counts, each tile linking to the screen it summarises", async () => {
    mockApi({ ...workspaceRoutes, [URL]: () => json(200, todayOf(), { ETag: '"t1"' }) });

    renderInWorkspace(<TodayDashboard />);
    await shown();

    const tiles = screen.getByRole("list", { name: "Today's appointments" });
    expect(within(tiles).getByRole("link", { name: /Waiting\s*3/ })).toHaveAttribute("href", "/queue");
    expect(within(tiles).getByRole("link", { name: /No-shows\s*1/ })).toHaveAttribute("href", "/queue");
    expect(within(tiles).getByRole("link", { name: /Completed\s*4/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Follow-ups due\s*2/ })).toHaveAttribute("href", "/follow-ups");
    expect(screen.getByText("Messages failed today").closest("li")).toHaveTextContent("1");
    // Not for front desk: there is no 7-day view.
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
  });

  it("lists who is next by token or slot time, with the first name and code only", async () => {
    mockApi({ ...workspaceRoutes, [URL]: () => json(200, todayOf()) });

    renderInWorkspace(<TodayDashboard />);
    await shown();

    const next = screen.getByRole("region", { name: "Next up" });
    const rows = within(next).getAllByRole("listitem");
    expect(rows[0]).toHaveTextContent("Token 4");
    expect(rows[0]).toHaveTextContent("Asha SC-0004");
    expect(rows[0]).toHaveTextContent("Waiting");
    expect(rows[1]).toHaveTextContent("10:30"); // 05:00 UTC on the clinic's (Kolkata) clock
    expect(rows[1]).toHaveTextContent("Not arrived");
    const sessions = screen.getByRole("region", { name: "Today's sessions" });
    expect(sessions).toHaveTextContent("Dr Meera Iyer");
    expect(sessions).toHaveTextContent("10:00–13:00");
    expect(sessions).toHaveTextContent("11 of 20 booked · 3 waiting · 4 completed");
  });

  it("M10-P5a: the quick actions say what they do, Book counting the open sessions", async () => {
    mockApi({ ...workspaceRoutes, [URL]: () => json(200, todayOf()) });

    renderInWorkspace(<TodayDashboard />);
    await shown();

    const quick = screen.getByRole("navigation", { name: "Quick actions" });
    const book = within(quick).getByRole("link", { name: /^Book an appointment/ });
    expect(book).toHaveAttribute("href", "/queue?book=1");
    expect(book).toHaveTextContent(/Choose a time in 1 open session$/);
    expect(within(quick).getByRole("link", { name: /^Add a walk-in/ })).toHaveTextContent("Check in straight to the queue");
    // Each session opens the queue, named for the session it belongs to.
    expect(screen.getByRole("link", { name: "View queue: 10:00–13:00, Dr Meera Iyer" })).toHaveAttribute("href", `/queue?doctor=${DOCTOR_ID}`);
  });

  it("M10-P5a: pending dues for those who see them, opening Dues", async () => {
    mockApi({
      ...workspaceRoutes,
      [URL]: () => json(200, todayOf({ dues: { total_paise: 412_000, patients: 3, bills: 5 } })),
    });

    renderInWorkspace(<TodayDashboard />);
    await shown();

    const dues = screen.getByRole("region", { name: "Pending dues" });
    expect(dues).toHaveTextContent("₹4,120.00");
    expect(within(dues).getByRole("link")).toHaveAttribute("href", "/dues");
    expect(dues).toHaveTextContent("3 patients owe across 5 bills");
  });

  it("M10-P5a: no dues card without the figures (a doctor, or no COLLECTION_VIEW)", async () => {
    mockApi({ ...workspaceRoutes, [URL]: () => json(200, todayOf()) });

    renderInWorkspace(<TodayDashboard />);
    await shown();

    expect(screen.queryByRole("region", { name: "Pending dues" })).not.toBeInTheDocument();
  });

  it("a quiet day says so instead of showing an empty list", async () => {
    mockApi({
      ...workspaceRoutes,
      [URL]: () =>
        json(200, todayOf({ sessions: [], next_patients: [], counts: { total: 0, not_arrived: 0, waiting: 0, in_consultation: 0, completed: 0, no_show: 0 } })),
    });

    renderInWorkspace(<TodayDashboard />);
    await shown();

    expect(screen.getByText("No one is waiting")).toBeInTheDocument();
    expect(screen.getByText("No sessions today")).toBeInTheDocument();
  });

  it("a doctor sees their own sessions and no clinic message count", async () => {
    mockApi({
      ...workspaceRoutes,
      "GET /api/v1/me": () => json(200, person([doctorMember])),
      [URL]: () => json(200, todayOf({ scope: "DOCTOR", messages_failed: null, week: weekOf() })),
    });

    renderInWorkspace(<TodayDashboard />);
    await shown();

    expect(screen.getByText(/· Your sessions$/)).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Your sessions" })).toBeInTheDocument();
    expect(screen.queryByText("Messages failed today")).not.toBeInTheDocument();
  });

  it("M10-P5b: a doctor's quick actions carry their figures, and the views switch sits by the title", async () => {
    const mine = { ...doctorMember, permissions: [...doctorMember.permissions, "CLINICAL_VIEW" as const] };
    mockApi({
      ...workspaceRoutes,
      "GET /api/v1/me": () => json(200, person([mine])),
      "GET /api/v1/my-patients": () => json(200, { items: [], total: 16, limit: 1, offset: 0 }),
      [URL]: () => json(200, todayOf({ scope: "DOCTOR", messages_failed: null, week: weekOf(), follow_ups_pending: 1 })),
    });

    renderInWorkspace(<TodayDashboard />);
    await shown();

    const quick = screen.getByRole("navigation", { name: "Quick actions" });
    expect(within(quick).getByRole("link", { name: /^Open my queue/ })).toHaveTextContent("1 session · 11 of 20 booked");
    expect(await within(quick).findByRole("link", { name: /^My patients/ })).toHaveTextContent("16 patients seen · latest first");
    expect(within(quick).getByRole("link", { name: /^My follow-ups/ })).toHaveTextContent("1 overdue patient to call");
    // The switch is part of the title's row, before the quick actions.
    const tabs = screen.getByRole("tablist", { name: "Views of the day" });
    expect(tabs.compareDocumentPosition(quick) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // No clinic message count: the follow-ups are one row.
    expect(screen.getByRole("link", { name: /^Follow-ups due\s*Past their follow-up date, not yet seen\s*1$/ })).toHaveAttribute("href", "/follow-ups");
  });

  it("M10-P5b: the doctor's last consultation, first name and code only, opens the visit", async () => {
    mockApi({
      ...workspaceRoutes,
      "GET /api/v1/me": () => json(200, person([doctorMember])),
      [URL]: () =>
        json(
          200,
          todayOf({
            scope: "DOCTOR",
            messages_failed: null,
            last_consultation: {
              visit_id: "01a2b000-0000-7000-8000-0000000000aa",
              patient_code: "SC-0042",
              patient_first_name: "Kiran",
              completed_at: "2026-12-16T07:20:00Z",
              locked: true,
            },
          }),
        ),
    });

    renderInWorkspace(<TodayDashboard />);
    await shown();

    const last = screen.getByRole("region", { name: "Last consultation" });
    expect(last).toHaveTextContent("Completed · locked");
    expect(last).toHaveTextContent("Kiran SC-0042");
    expect(last).toHaveTextContent("16 Dec 2026, 12:50 IST");
    expect(within(last).getByRole("link", { name: "Open: Kiran's consultation" })).toHaveAttribute(
      "href",
      "/visits/01a2b000-0000-7000-8000-0000000000aa",
    );
  });

  it("M10-P5b: no last consultation card for the clinic's view", async () => {
    mockApi({ ...workspaceRoutes, [URL]: () => json(200, todayOf()) });

    renderInWorkspace(<TodayDashboard />);
    await shown();

    expect(screen.queryByRole("region", { name: "Last consultation" })).not.toBeInTheDocument();
  });

  it("owners get the last 7 days in a second tab, reachable with the keyboard", async () => {
    mockApi({
      ...workspaceRoutes,
      "GET /api/v1/me": () => json(200, person([owner])),
      [URL]: () =>
        json(200, todayOf({ week: weekOf((i) => (i === 4 ? { appointments: 8, completed: 6, no_show: 2, messages_sent: 5 } : {})) })),
    });

    renderInWorkspace(<TodayDashboard />);
    await shown();

    const tabs = screen.getByRole("tablist", { name: "Views of the day" });
    const todayTab = within(tabs).getByRole("tab", { name: "Today" });
    expect(todayTab).toHaveAttribute("aria-selected", "true");

    todayTab.focus();
    fireEvent.keyDown(todayTab, { key: "ArrowRight" });
    const weekTab = within(tabs).getByRole("tab", { name: "Last 7 days" });
    await waitFor(() => expect(weekTab).toHaveAttribute("aria-selected", "true"));

    const table = screen.getByRole("table");
    const rows = within(table).getAllByRole("row");
    expect(rows).toHaveLength(8); // the header and seven days
    expect(rows[5]).toHaveTextContent("8625%5"); // 8 appointments, 6 completed, 25% no-shows, 5 sent
  });

  it("M10-P5c: the owner's follow-ups show the answer rate, and the team is a tile beside dues", async () => {
    const ownerAll = membership(CLINIC_A, "Alpha Clinic", "OWNER", {
      permissions: ["CLINIC_VIEW", "DOCTORS_VIEW", "PATIENTS_MANAGE", "USAGE_METRICS_VIEW", "STAFF_MANAGE", "COLLECTION_VIEW"],
    });
    mockApi({
      ...workspaceRoutes,
      "GET /api/v1/me": () => json(200, person([ownerAll])),
      "GET /api/v1/clinic/staff": () =>
        json(200, { items: [{ status: "ACTIVE" }, { status: "ACTIVE" }, { status: "INVITED" }].map((m, i) => ({ membership_id: `m${i}`, user_id: `u${i}`, full_name: `P ${i}`, role: "FRONT_DESK", status: m.status })) }),
      [URL]: () =>
        json(200, todayOf({ requests_answered_30d: 9, requests_expired_30d: 1, dues: { total_paise: 412_000, patients: 3, bills: 5 } })),
    });

    renderInWorkspace(<TodayDashboard />);
    await shown();

    const quick = screen.getByRole("navigation", { name: "Quick actions" });
    expect(within(quick).getByRole("link", { name: /^See the queue/ })).toHaveTextContent("1 open session · tokens mode");
    const figures = screen.getByRole("region", { name: "Follow-ups and messages" });
    expect(figures).toHaveTextContent("Answered in time90%");
    expect(figures).toHaveTextContent("Failed today1");
    expect(figures).toHaveTextContent("Last 30 days: 1 booking request expired unanswered.");
    const team = await screen.findByRole("region", { name: "Team members" });
    expect(await within(team).findByText("1 invitation open")).toBeInTheDocument();
    expect(within(team).getByRole("link")).toHaveAttribute("href", "/team");
    expect(screen.getByRole("region", { name: "Pending dues" }).parentElement).toBe(team.parentElement);
  });

  it("shows a skeleton while loading, then the numbers", async () => {
    // Every request waits until the test answers; then all of them, and any later one, get the day.
    // (The polling restarts when the workspace settles, so the first request may not be the last.)
    let answered = false;
    const waiting: ((r: Response) => void)[] = [];
    mockApi({
      ...workspaceRoutes,
      [URL]: () => (answered ? json(200, todayOf()) : new Promise<Response>((resolve) => waiting.push(resolve))),
    });

    renderInWorkspace(<TodayDashboard />);

    expect(await screen.findByText("Loading today…")).toHaveAttribute("role", "status");
    answered = true;
    for (const resolve of waiting.splice(0)) resolve(json(200, todayOf()));
    await shown();
  });

  it("the API down shows the error with its Ref, and Try again loads the day", async () => {
    let up = false;
    mockApi({
      ...workspaceRoutes,
      [URL]: () => (up ? json(200, todayOf()) : apiError(503, "SYS_UNAVAILABLE", "The service is unavailable.")),
    });

    renderInWorkspace(<TodayDashboard />);

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Ref: test-ref");
    up = true;
    fireEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    await shown();
  });
});
