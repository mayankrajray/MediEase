import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SessionProvider } from "@/features/auth/SessionProvider";
import { ops } from "@/features/auth/testing";
import { resetRefreshState } from "@/lib/auth/refresh";
import { json, mockApi } from "@/test/api";
import { navigation, resetNavigation } from "@/test/navigation";

import { OpsShell } from "../OpsShell";
import { ApplicationsScreen } from "./ApplicationsScreen";

vi.mock("next/navigation", async () => (await import("@/test/navigation")).nextNavigationMock);

beforeEach(() => {
  resetNavigation();
  navigation.pathname = "/ops/applications";
  resetRefreshState();
  document.cookie = "me_csrf=csrf-token; path=/";
});

afterEach(() => {
  document.cookie = "me_csrf=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT";
});

const application = (id: string, reference: string, status: string) => ({
  id,
  reference,
  kind: "SOLO_DOCTOR",
  clinic_name: "Banyan Corner Clinic",
  city: "Pune",
  doctors: 1,
  submitted_at: "2026-12-20T05:00:00Z",
  email_verified_at: "2026-12-20T05:05:00Z",
  possible_duplicate: id === "a1",
  status,
  taken_at: null,
  decided_at: null,
});

function routes() {
  mockApi({
    "GET /api/v1/me": () => json(200, ops()),
    "GET /api/v1/ops/clinics": () => json(200, { items: [] }),
    "GET /api/v1/ops/clinic-usage": () => json(200, { generated_at: "2026-12-23T09:30:00Z", weeks: [], summary: {}, clinics: [] }),
    "GET /api/v1/ops/applications": (call) => {
      const queue = call.search.get("queue");
      if (queue === "waiting") return json(200, { items: [application("a1", "MA-2026-0001", "PENDING")] });
      if (queue === "review") return json(200, { items: [application("a2", "MA-2026-0002", "UNDER_REVIEW")] });
      return json(200, { items: [] });
    },
  });
}

describe("Applications screen (M10-P2c, issue #102)", () => {
  it("shows each queue's count, the waiting cards, and the empty state for Decided", async () => {
    routes();
    render(
      <SessionProvider>
        <OpsShell>
          <ApplicationsScreen />
        </OpsShell>
      </SessionProvider>,
    );

    expect(await screen.findByRole("heading", { level: 1, name: "Clinic applications" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Create clinic directly" })).toHaveAttribute("href", "/ops/clinics/new");
    const tabs = screen.getByRole("tablist", { name: "Queue" });
    expect(await within(tabs).findByRole("tab", { name: "Waiting 1" })).toHaveAttribute("aria-selected", "true");
    expect(within(tabs).getByRole("tab", { name: "Under review 1" })).toBeInTheDocument();
    expect(within(tabs).getByRole("tab", { name: "Decided 0" })).toBeInTheDocument();

    const waiting = screen.getByRole("list", { name: "Waiting applications" });
    expect(within(waiting).getByRole("link", { name: "MA-2026-0001" })).toHaveAttribute("href", "/ops/applications/a1");
    expect(within(waiting).getByText("Possible duplicate")).toBeInTheDocument();
    expect(within(waiting).getByText("Banyan Corner Clinic, Pune")).toBeInTheDocument();

    fireEvent.click(within(tabs).getByRole("tab", { name: "Decided 0" }));
    expect(screen.getByRole("heading", { name: "No applications here." })).toBeInTheDocument();
    expect(screen.getByText("Decided", { selector: "strong" })).toBeInTheDocument();
  });
});
