import { describe, expect, it } from "vitest";

import { currentHub, visibleNav, type NavItem } from "./nav";
import { WORKSPACE_NAV } from "./workspace";

const items: readonly NavItem[] = [
  { href: "/queue", label: "Queue" },
  { href: "/staff", label: "Staff", requires: "STAFF_MANAGE" },
  { href: "/settings", label: "Settings", requires: "CLINIC_MANAGE" },
];

const OWNER = ["CLINIC_VIEW", "APPOINTMENTS_MANAGE", "PATIENTS_MANAGE", "REMINDERS_SCHEDULE", "STAFF_MANAGE", "SCHEDULES_MANAGE", "CLINICAL_VIEW", "DOCTORS_VIEW", "AUDIT_VIEW"] as const;
const DOCTOR = ["CLINIC_VIEW", "PATIENTS_MANAGE", "REMINDERS_SCHEDULE", "CLINICAL_VIEW", "CLINICAL_WRITE", "DOCTORS_VIEW"] as const;
const DESK = ["CLINIC_VIEW", "APPOINTMENTS_MANAGE", "PATIENTS_MANAGE", "REMINDERS_SCHEDULE", "DOCTORS_VIEW"] as const;

describe("visibleNav", () => {
  it("FR-AUTH-03: shows items with no requirement to everyone", () => {
    expect(visibleNav([], items).map((i) => i.label)).toEqual(["Queue"]);
  });

  it("FR-AUTH-03: shows an item only to roles holding its permission", () => {
    expect(visibleNav(["CLINIC_VIEW"], items).map((i) => i.label)).toEqual(["Queue"]);
    expect(visibleNav(["STAFF_MANAGE", "CLINIC_MANAGE"], items).map((i) => i.label)).toEqual([
      "Queue",
      "Staff",
      "Settings",
    ]);
  });
});

describe("each workspace's navigation (M6a-P6, decision 3A; FR-UX-04)", () => {
  it("M10-P5c: the owner's six hubs, each linking to the first page the role may see", () => {
    const owner = visibleNav(OWNER, WORKSPACE_NAV.OWNER);
    expect(owner.map((i) => i.label)).toEqual(["Today", "Queue & Requests", "Patients", "Follow-ups", "Clinic & Team", "Assistant"]);
    // Billing is left out: these permissions see none of its pages.
    const clinic = owner.find((i) => i.label === "Clinic & Team");
    expect(clinic?.href).toBe("/team");
    expect(clinic?.tabs?.map((t) => t.label)).toEqual(["Team", "Schedule", "Audit log", "Notifications", "Appearance"]);
  });

  it("M10-P5c: a hub links to its first visible tab, and the path finds the current hub", () => {
    const billing = visibleNav(["BILLING_MANAGE", "COLLECTION_VIEW"], WORKSPACE_NAV.OWNER).find((i) => i.label === "Billing");
    expect(billing?.href).toBe("/bills");
    const duesOnly = visibleNav(["COLLECTION_VIEW"], WORKSPACE_NAV.OWNER).find((i) => i.label === "Billing");
    expect([duesOnly?.href, duesOnly?.tabs?.map((t) => t.label)]).toEqual(["/dues", ["Dues", "Collection"]]);
    const owner = visibleNav(OWNER, WORKSPACE_NAV.OWNER);
    expect(currentHub(owner, "/settings/audit")?.label).toBe("Clinic & Team");
    expect(currentHub(owner, "/booking-requests")?.label).toBe("Queue & Requests");
    expect(currentHub(owner, "/today")).toBeUndefined();
  });

  it("the doctor works on their own day and patients", () => {
    expect(visibleNav(DOCTOR, WORKSPACE_NAV.DOCTOR).map((i) => i.label)).toEqual([
      "Today",
      "My queue",
      "My patients",
      "My follow-ups",
      "My schedule",
      "Notifications",
      "Appearance",
    ]);
  });

  it("the front desk runs the day, with no clinical or admin pages", () => {
    expect(visibleNav(DESK, WORKSPACE_NAV.FRONT_DESK).map((i) => i.label)).toEqual([
      "Today",
      "Queue",
      "Booking requests",
      "Patients",
      "Follow-ups",
      "Assistant",
      "Notifications",
      "Appearance",
    ]);
  });

  it("the three lists differ (FR-UX-05)", () => {
    const labels = (Object.keys(WORKSPACE_NAV) as (keyof typeof WORKSPACE_NAV)[]).map((w) =>
      WORKSPACE_NAV[w].map((i) => i.label).join("|"),
    );
    expect(new Set(labels).size).toBe(3);
  });
});
