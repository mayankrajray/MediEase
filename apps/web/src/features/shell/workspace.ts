/**
 * Role workspaces (M6a-P6, decisions 1A, 3A, 4A, 6A; FR-UX-01..06).
 *
 * A workspace is a **view**, never a permission: it decides the navigation, Today's shape and
 * the quick actions, while the API keeps deciding what the role may do. It comes from the
 * membership's role; a practising owner (role `OWNER` with a doctor profile, `doctor_id`)
 * chooses Owner or Doctor, remembered per clinic in this browser, Owner by default.
 */

import {
  Building2,
  Bell,
  CalendarClock,
  CalendarDays,
  CircleDollarSign,
  Inbox,
  LayoutDashboard,
  ListOrdered,
  MessageSquareText,
  ReceiptText,
  SunMoon,
  Users,
  Wallet,
} from "lucide-react";

import type { Membership, Role } from "@/features/auth/landing";

import type { NavItem } from "./nav";

export type Workspace = Role;

export const WORKSPACE_LABELS: Readonly<Record<Workspace, string>> = {
  OWNER: "Owner",
  DOCTOR: "Doctor",
  FRONT_DESK: "Front desk",
};

const STORAGE_PREFIX = "mediease.workspace.";

/** An owner who also practises here: the only person with a choice of workspace. */
export function canSwitch(membership: Membership): boolean {
  return membership.role === "OWNER" && membership.doctor_id !== null;
}

/** The workspace for this membership, given the remembered choice (ignored when not allowed). */
export function resolveWorkspace(membership: Membership, remembered: string | null): Workspace {
  if (canSwitch(membership) && remembered === "DOCTOR") return "DOCTOR";
  return membership.role;
}

export function readRememberedWorkspace(clinicId: string): string | null {
  try {
    return window.localStorage.getItem(`${STORAGE_PREFIX}${clinicId}`);
  } catch {
    return null; // storage refused (private mode): Owner by default
  }
}

export function rememberWorkspace(clinicId: string, workspace: Workspace): void {
  try {
    window.localStorage.setItem(`${STORAGE_PREFIX}${clinicId}`, workspace);
  } catch {
    // Not remembered; the choice still applies to this tab.
  }
}

/**
 * Each workspace's navigation (decision 3A). An item appears only once its page exists:
 * booking requests (M6b-P4) and payments (M8) join in their phases; notifications joined in P7. A page left
 * out of a workspace stays reachable by URL when the role is allowed (the switch is a view).
 */
const DAY = "Daily work";
const PATIENTS = "Patients";
const MONEY = "Billing";
const CLINIC = "Clinic";
const TOOLS = "Help and alerts";
// M10-P5c: the owner's hubs, grouped as the owner mockup draws them.
const PATIENTS_AND_BILLING = "Patients and billing";
const CLINIC_AND_HELP = "Clinic and help";

export const WORKSPACE_NAV: Readonly<Record<Workspace, readonly NavItem[]>> = {
  // M10-P5c (issue #114, developer's Q1), to mediease_owner_redesign.html: hubs, each hub's pages
  // as tabs above them (HubTabs). Every page keeps its own URL and permission. Patients and
  // Follow-ups are two links rather than the mockup's one hub (developer, 26 Dec 2026).
  OWNER: [
    { href: "/today", label: "Today", icon: LayoutDashboard, group: DAY },
    {
      href: "/queue",
      label: "Queue & Requests",
      icon: ListOrdered,
      group: DAY,
      tabs: [
        { href: "/queue", label: "Queue" },
        // M6b-P4 (spec R22): what patients asked for on the clinic page.
        { href: "/booking-requests", label: "Booking requests", requires: "APPOINTMENTS_MANAGE" },
      ],
    },
    { href: "/patients", label: "Patients", requires: "PATIENTS_MANAGE", icon: Users, group: PATIENTS_AND_BILLING },
    { href: "/follow-ups", label: "Follow-ups", requires: "REMINDERS_SCHEDULE", icon: CalendarClock, group: PATIENTS_AND_BILLING },
    {
      href: "/bills",
      label: "Billing",
      icon: ReceiptText,
      group: PATIENTS_AND_BILLING,
      tabs: [
        // M6d-P2 (FR-BIL-02), M6d-P3 (FR-BIL-05), M6d-P5 (FR-BIL-06).
        { href: "/bills", label: "Bills", requires: "BILLING_MANAGE" },
        { href: "/dues", label: "Dues", requires: "COLLECTION_VIEW" },
        { href: "/collection", label: "Collection", requires: "COLLECTION_VIEW" },
      ],
    },
    {
      href: "/team",
      label: "Clinic & Team",
      icon: Building2,
      group: CLINIC_AND_HELP,
      tabs: [
        // Issue #131 (Q-C1): the clinic's details and doctors, owners only.
        { href: "/settings/clinic", label: "Clinic", requires: "CLINIC_MANAGE" },
        { href: "/team", label: "Team", requires: "STAFF_MANAGE" },
        { href: "/settings/schedule", label: "Schedule", requires: "SCHEDULES_MANAGE" },
        // M6d-P1 (FR-BIL-01): the fee schedule, owners only (others reach it by URL to read it).
        { href: "/settings/fees", label: "Fees", requires: "FEES_MANAGE" },
        // M6c-P4 (FR-ONB-10): the directory listing and doctor visibility, owners only.
        { href: "/settings/listing", label: "Directory", requires: "CLINIC_MANAGE" },
        // M6d-P7 (FR-SUB-01): the plan, its use and the trial, owners only.
        { href: "/settings/plan", label: "Plan", requires: "CLINIC_MANAGE" },
        // M8-P6 (Q-P6-2): MediEase's invoices to the clinic, owners only.
        { href: "/settings/invoices", label: "Invoices", requires: "CLINIC_MANAGE" },
        // M6a-P8 (FR-AUD-03): the clinic's audit log, owners only.
        { href: "/settings/audit", label: "Audit log", requires: "AUDIT_VIEW" },
        { href: "/settings/notifications", label: "Notifications" },
        // M10-P2a: light, dark or the device's setting; the mockup has no place for it (Q1).
        { href: "/settings/appearance", label: "Appearance" },
      ],
    },
    // M7a-P5 (spec assistant): the staff assistant, with the member's own permissions.
    { href: "/assistant", label: "Assistant", requires: "APPOINTMENTS_MANAGE", icon: MessageSquareText, group: CLINIC_AND_HELP },
  ],
  DOCTOR: [
    { href: "/today", label: "Today", icon: LayoutDashboard, group: DAY },
    { href: "/queue", label: "My queue", icon: ListOrdered, group: DAY },
    { href: "/my-patients", label: "My patients", requires: "CLINICAL_VIEW", icon: Users, group: PATIENTS },
    { href: "/follow-ups", label: "My follow-ups", requires: "REMINDERS_SCHEDULE", icon: CalendarClock, group: PATIENTS },
    { href: "/my-schedule", label: "My schedule", requires: "DOCTORS_VIEW", icon: CalendarDays, group: CLINIC },
    { href: "/bills", label: "My bills", requires: "BILLING_MANAGE", icon: ReceiptText, group: MONEY },
    // M7a-P5 (spec assistant): the staff assistant, with the member's own permissions.
    { href: "/assistant", label: "Assistant", requires: "APPOINTMENTS_MANAGE", icon: MessageSquareText, group: TOOLS },
    { href: "/settings/notifications", label: "Notifications", icon: Bell, group: TOOLS },
    // M10-P2a (issue #98): light, dark or the device's setting, every member.
    { href: "/settings/appearance", label: "Appearance", icon: SunMoon, group: TOOLS },
  ],
  FRONT_DESK: [
    { href: "/today", label: "Today", icon: LayoutDashboard, group: DAY },
    { href: "/queue", label: "Queue", icon: ListOrdered, group: DAY },
    { href: "/booking-requests", label: "Booking requests", requires: "APPOINTMENTS_MANAGE", icon: Inbox, group: DAY },
    { href: "/patients", label: "Patients", requires: "PATIENTS_MANAGE", icon: Users, group: PATIENTS },
    { href: "/follow-ups", label: "Follow-ups", requires: "REMINDERS_SCHEDULE", icon: CalendarClock, group: PATIENTS },
    { href: "/bills", label: "Bills", requires: "BILLING_MANAGE", icon: ReceiptText, group: MONEY },
    { href: "/dues", label: "Dues", requires: "COLLECTION_VIEW", icon: CircleDollarSign, group: MONEY },
    { href: "/collection", label: "Collection", requires: "COLLECTION_VIEW", icon: Wallet, group: MONEY },
    // M7a-P5 (spec assistant): the staff assistant, with the member's own permissions.
    { href: "/assistant", label: "Assistant", requires: "APPOINTMENTS_MANAGE", icon: MessageSquareText, group: TOOLS },
    { href: "/settings/notifications", label: "Notifications", icon: Bell, group: TOOLS },
    // M10-P2a (issue #98): light, dark or the device's setting, every member.
    { href: "/settings/appearance", label: "Appearance", icon: SunMoon, group: TOOLS },
  ],
};

export type QuickAction =
  | { readonly kind: "link"; readonly label: string; readonly href: string }
  | { readonly kind: "register"; readonly label: string }
  | { readonly kind: "book"; readonly label: string }
  | { readonly kind: "walk-in"; readonly label: string };

/** Today's three quick actions per workspace (decision 4A, FR-UX-05). */
export const QUICK_ACTIONS: Readonly<Record<Workspace, readonly QuickAction[]>> = {
  // M10-P5c: in the owner mockup's order, the queue first.
  OWNER: [
    { kind: "link", label: "See the queue", href: "/queue" },
    { kind: "link", label: "Invite someone", href: "/team?invite=1" },
    { kind: "link", label: "Schedule settings", href: "/settings/schedule" },
  ],
  DOCTOR: [
    { kind: "link", label: "Open my queue", href: "/queue" },
    { kind: "link", label: "My patients", href: "/my-patients" },
    { kind: "link", label: "My follow-ups", href: "/follow-ups" },
  ],
  FRONT_DESK: [
    { kind: "register", label: "Register a patient" },
    { kind: "link", label: "Book an appointment", href: "/queue?book=1" },
    { kind: "link", label: "Add a walk-in", href: "/queue?walk-in=1" },
  ],
};
