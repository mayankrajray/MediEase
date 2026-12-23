import { PLAN_LABELS, type Plan } from "@/features/plan/api";

import type { OpsApplications, OpsClinic, OpsClinics, OpsUsage } from "../OpsData";

/**
 * M10-P2c (issue #102): the Clinics screen's figures, from `GET /ops/clinics` (status, plan,
 * onboarding) and four weeks of `GET /ops/clinic-usage` (weeks, people, last active, delivery),
 * joined by clinic id. Pure, so the screen and its tests share one meaning for each number.
 */

export type UsageRow = OpsUsage["clinics"][number];

export interface ClinicCard {
  readonly clinic: OpsClinic;
  readonly usage: UsageRow | null;
  /** Visits per week, oldest first (the last is the current week). */
  readonly weekly: readonly number[];
  readonly visits: number;
  readonly prescriptions: number;
  readonly delivery: Delivery;
}

export interface Delivery {
  readonly ok: boolean;
  /** "No problems", "69 not sent", "3 failed". */
  readonly label: string;
  /** "All clear", "WhatsApp is switched off", "Delivery failed in the last 7 days". */
  readonly note: string;
}

export function delivery(row: UsageRow | null): Delivery {
  if (row === null) return { ok: true, label: "No problems", note: "No messages yet" };
  if (row.health.not_sent > 0) {
    return { ok: false, label: `${count(row.health.not_sent)} not sent`, note: "WhatsApp is switched off" };
  }
  if (row.health.failed_messages_7d > 0) {
    return { ok: false, label: `${count(row.health.failed_messages_7d)} failed`, note: "Delivery failed in the last 7 days" };
  }
  return { ok: true, label: "No problems", note: "All clear" };
}

export function cards(clinics: OpsClinics, usage: OpsUsage | null): ClinicCard[] {
  const rows = new Map((usage?.clinics ?? []).map((row) => [row.clinic_id, row]));
  return clinics.map((clinic) => {
    const row = rows.get(clinic.id) ?? null;
    const weekly = row?.weeks.map((week) => week.counts.visits) ?? (usage?.weeks.map(() => 0) ?? []);
    return {
      clinic,
      usage: row,
      weekly,
      visits: weekly.reduce((sum, n) => sum + n, 0),
      prescriptions: row?.weeks.reduce((sum, week) => sum + week.counts.prescriptions, 0) ?? 0,
      delivery: delivery(row),
    };
  });
}

export type StatusFilter = "ALL" | "ACTIVE" | "SUSPENDED";
export type PlanFilter = "ALL" | Plan;

/** The list as filtered by the header search (name or slug), status and plan. */
export function filtered(list: readonly ClinicCard[], query: string, status: StatusFilter, plan: PlanFilter): ClinicCard[] {
  const q = query.trim().toLowerCase();
  return list.filter(({ clinic }) => {
    const matches = q === "" || clinic.name.toLowerCase().includes(q) || clinic.slug.toLowerCase().includes(q);
    return matches && (status === "ALL" || clinic.status === status) && (plan === "ALL" || clinic.subscription.plan === plan);
  });
}

export interface Kpis {
  readonly active: number;
  readonly clinics: number;
  readonly visits: number;
  readonly prescriptions: number;
  readonly bills: number;
  readonly notSent: number;
  /** Clinics with messages held back because sending is switched off. */
  readonly switchedOff: number;
}

export function kpis(usage: OpsUsage): Kpis {
  return {
    active: usage.summary.active_clinics,
    clinics: usage.summary.clinics,
    visits: usage.summary.totals.visits,
    prescriptions: usage.summary.totals.prescriptions,
    bills: usage.summary.totals.bills,
    notSent: usage.summary.not_sent,
    switchedOff: usage.clinics.filter((row) => row.health.not_sent > 0).length,
  };
}

export function waitingLabel(waiting: OpsApplications): string {
  if (waiting.length === 0) return "No applications waiting →";
  return waiting.length === 1 ? "1 application to review →" : `${waiting.length} applications to review →`;
}

const NUMBER = new Intl.NumberFormat("en-IN");
export const count = (n: number): string => NUMBER.format(n);

const SHORT = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
/** "30 Nov": a week's Monday, as the snapshot's axis shows it. */
export const weekShort = (start: string): string => SHORT.format(new Date(`${start}T00:00:00Z`));

const STARTED = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});
/** "15 Nov 2026, 04:20 IST", or a dash when the clinic has no onboarding record. */
export function started(clinic: OpsClinic): string {
  const at = clinic.onboarding?.started_at;
  return at ? `${STARTED.format(new Date(at))} IST` : "–";
}

export function people(row: UsageRow | null): string {
  if (row === null) return "–";
  const { members, active_7d } = row.staff;
  return `${members} ${members === 1 ? "person" : "people"} (${active_7d} active in 7 days)`;
}

/** The current monthly prices (landing pricing, M10-P1), as the plan select shows them. */
export const PLAN_PRICES: Readonly<Record<Plan, string>> = { SOLO: "₹2,000", CLINIC: "₹3,500", PLUS: "₹5,000" };
export const planOption = (plan: Plan): string => `${PLAN_LABELS[plan]} (${PLAN_PRICES[plan]}/mo)`;

export const STEPS = [
  { key: "clinic_created_at", label: "Clinic created" },
  { key: "doctors_added_at", label: "Doctors added" },
  { key: "staff_invited_at", label: "Staff invited" },
  { key: "patients_imported_at", label: "Patients imported" },
] as const;
