"use client";

import { PauseCircle, PlayCircle, Upload } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { cx } from "@/components/ui/cx";
import { ErrorNotice } from "@/features/auth/ErrorNotice";
import { useSession } from "@/features/auth/SessionProvider";
import { PLAN_LABELS, PLANS, setPlan, type Plan } from "@/features/plan/api";
import { sessionPost } from "@/lib/auth/refresh";

import { useOpsData, type OpsUsage } from "../OpsData";
import { StatusBadge, useOpsToast } from "../ui";
import { ImportDialog } from "./ImportDialog";
import { count, people, planOption, started, STEPS, weekShort, type ClinicCard } from "./model";
import { SuspendDialog } from "./SuspendDialog";
import { TimezoneDialog } from "./TimezoneDialog";
import { WhatsAppSection } from "./WhatsAppSection";

/**
 * M10-P2c (issue #102): the selected clinic, as the mockup's inspector: name, status, slug and
 * *Full usage →*; when it started and its people; the plan with *Save plan* (enabled once
 * changed); the four-week visits snapshot and WhatsApp delivery; the clinic's own WhatsApp number
 * (M8-P1); the onboarding steps; *Import patients* and *Suspend…* or *Reactivate*. Every action is
 * the existing ops API (OPS_ADMIN).
 */
export function Inspector({ card, labels, weeks }: { card: ClinicCard; labels: readonly string[]; weeks: OpsUsage["weeks"] }) {
  const { clinic } = card;
  const { refresh } = useOpsData();
  const { endSession } = useSession();
  const toast = useOpsToast();
  const [choice, setChoice] = useState<{ readonly id: string; readonly plan: Plan }>({ id: clinic.id, plan: clinic.subscription.plan });
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<unknown>(null);
  const [dialog, setDialog] = useState<"import" | "suspend" | "timezone" | null>(null);
  // A new clinic selected starts from its own plan.
  const plan = choice.id === clinic.id ? choice.plan : clinic.subscription.plan;
  const changed = plan !== clinic.subscription.plan;
  const max = Math.max(...card.weekly, 1);

  async function save() {
    setSaving(true);
    setProblem(null);
    try {
      await setPlan(clinic.id, plan);
      toast(`Updated ${clinic.name} to ${PLAN_LABELS[plan]}`);
      refresh();
    } catch (failure) {
      if (!endSession(failure)) setProblem(failure);
    } finally {
      setSaving(false);
    }
  }

  async function reactivate() {
    setProblem(null);
    try {
      await sessionPost("/api/v1/ops/clinics/{clinic_id}/reactivate", undefined, { pathParams: { clinic_id: clinic.id } });
      toast(`${clinic.name} reactivated`);
      refresh();
    } catch (failure) {
      if (!endSession(failure)) setProblem(failure);
    }
  }

  return (
    <div className="overflow-hidden rounded-xl border border-line bg-surface shadow-sm">
      <div className="border-b border-line bg-surface-muted/40 p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-bold text-slate-900">{clinic.name}</h2>
              <StatusBadge status={clinic.status} />
            </div>
            <p className="mt-0.5 font-mono text-xs text-slate-600">{clinic.slug}</p>
          </div>
          <Link href={`/ops/usage?clinic=${encodeURIComponent(clinic.id)}`} className="shrink-0 text-xs font-semibold text-brand-800 hover:underline">
            Full usage →
          </Link>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
          <div className="rounded-lg border border-line bg-surface px-3 py-2">
            <span className="block text-slate-500">Started</span>
            <span className="font-semibold text-slate-900">{started(clinic)}</span>
          </div>
          <div className="rounded-lg border border-line bg-surface px-3 py-2">
            <span className="block text-slate-500">People</span>
            <span className="font-semibold text-slate-900">{people(card.usage)}</span>
          </div>
          {/* Issue #133: MediEase changes the clinic's timezone; owners cannot (#131, Q-C4). */}
          <div className="col-span-2 flex items-center justify-between gap-2 rounded-lg border border-line bg-surface px-3 py-2">
            <span>
              <span className="block text-slate-500">Timezone</span>
              <span className="font-semibold text-slate-900">{clinic.timezone}</span>
            </span>
            <button type="button" onClick={() => setDialog("timezone")} className="text-xs font-semibold text-brand-800 hover:underline">
              Change…{" "}<span className="sr-only">the timezone</span>
            </button>
          </div>
        </div>
      </div>

      <div className="space-y-5 p-5">
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <label htmlFor={`plan-${clinic.id}`} className="text-xs font-bold uppercase tracking-wide text-slate-600">
              Subscription plan
            </label>
            <span className="text-xs text-slate-500">
              Current: <strong className="text-slate-900">{clinic.subscription.plan_name}</strong>
            </span>
          </div>
          <div className="flex items-center gap-2">
            <select
              id={`plan-${clinic.id}`}
              value={plan}
              onChange={(event) => setChoice({ id: clinic.id, plan: event.target.value as Plan })}
              className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-surface px-3 py-2 text-sm font-semibold text-slate-900 focus:border-brand-700 focus:outline-none"
            >
              {PLANS.map((p) => (
                <option key={p} value={p}>
                  {planOption(p)}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={!changed || saving}
              onClick={() => void save()}
              className={cx(
                "rounded-lg px-3.5 py-2 text-sm font-semibold transition-colors",
                changed && !saving ? "bg-primary text-white hover:bg-primary-hover" : "cursor-not-allowed bg-slate-100 text-slate-500",
              )}
            >
              {saving ? "Saving…" : "Save plan"}
            </button>
          </div>
        </div>

        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wide text-slate-600">4-week visits snapshot</span>
            <span className="text-xs font-semibold text-slate-900">
              {count(card.visits)} visits · {count(card.prescriptions)} Rx
            </span>
          </div>
          <div
            className="grid h-32 items-end gap-2 rounded-lg border border-line bg-surface-muted/60 px-3 pb-2.5 pt-4"
            style={{ gridTemplateColumns: `repeat(${Math.max(card.weekly.length, 1)}, minmax(0, 1fr))` }}
          >
            {card.weekly.map((value, i) => (
              <div key={weeks[i]?.start ?? i} className="flex h-full flex-col items-center justify-end gap-1">
                <span className="text-[11px] font-bold text-slate-900">{value}</span>
                <div
                  aria-hidden="true"
                  className={cx("w-full max-w-7 rounded-t", value === 0 ? "bg-line" : "bg-brand-700")}
                  style={{ height: `${value === 0 ? 6 : Math.max(18, Math.round((value / max) * 64))}px` }}
                />
                <span className="w-full truncate text-center text-[10px] font-medium text-slate-500">
                  {labels[i] ?? weekShort(weeks[i]?.start ?? "")}
                </span>
              </div>
            ))}
          </div>
          <div className="flex items-center justify-between pt-0.5 text-xs">
            <span className="text-slate-600">WhatsApp delivery</span>
            <span className="font-medium text-slate-900">
              {card.delivery.label} · <span className="text-slate-500">{card.delivery.note}</span>
            </span>
          </div>
        </div>

        <WhatsAppSection key={clinic.id} clinicId={clinic.id} clinicName={clinic.name} />

        <div className="space-y-2">
          <span className="block text-xs font-bold uppercase tracking-wide text-slate-600">Onboarding steps</span>
          {clinic.onboarding ? (
            <div className="grid grid-cols-2 gap-2">
              {STEPS.map((step) => {
                const done = clinic.onboarding?.[step.key] != null;
                return (
                  <div key={step.key} className="flex items-center justify-between rounded-lg border border-line bg-surface-muted/70 px-2.5 py-1.5 text-xs">
                    <span className="text-slate-600">{step.label}</span>
                    <span className={cx("font-bold", done ? "text-brand-900" : "text-slate-600")}>{done ? "Yes" : "No"}</span>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-xs text-slate-500">No onboarding steps recorded: this clinic was imported, not set up in the wizard.</p>
          )}
          {clinic.status === "ONBOARDING" && (
            <Link href={`/ops/clinics/new?clinic=${encodeURIComponent(clinic.id)}`} className="inline-block text-xs font-semibold text-brand-800 hover:underline">
              Continue setup →
            </Link>
          )}
        </div>

        {problem !== null && <ErrorNotice error={problem} />}

        <div className="flex flex-wrap items-center gap-2.5 border-t border-line pt-4">
          <button
            type="button"
            onClick={() => setDialog("import")}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-brand-200 bg-brand-50 px-3.5 py-2 text-sm font-semibold text-brand-900 transition-colors hover:bg-brand-100"
          >
            <Upload aria-hidden="true" className="size-4" />
            <span>Import patients</span>
          </button>
          {clinic.status === "SUSPENDED" ? (
            <button
              type="button"
              onClick={() => void reactivate()}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-sm font-semibold text-white transition-colors hover:bg-primary-hover"
            >
              <PlayCircle aria-hidden="true" className="size-4" />
              <span>Reactivate</span>
            </button>
          ) : clinic.status === "ACTIVE" ? (
            <button
              type="button"
              onClick={() => setDialog("suspend")}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-surface px-3.5 py-2 text-sm font-semibold text-slate-900 transition-colors hover:bg-surface-muted"
            >
              <PauseCircle aria-hidden="true" className="size-4" />
              <span>Suspend…</span>
            </button>
          ) : null}
        </div>
      </div>

      {dialog === "import" && <ImportDialog clinic={clinic} onClose={() => setDialog(null)} />}
      {dialog === "timezone" && (
        <TimezoneDialog
          clinicId={clinic.id}
          clinicName={clinic.name}
          current={clinic.timezone}
          onClose={() => setDialog(null)}
          onChanged={(zone) => {
            setDialog(null);
            toast(`${clinic.name} now runs on ${zone}`);
            refresh();
          }}
        />
      )}
      {dialog === "suspend" && (
        <SuspendDialog
          clinic={clinic}
          onClose={() => setDialog(null)}
          onDone={() => {
            setDialog(null);
            toast(`${clinic.name} suspended`);
            refresh();
          }}
        />
      )}
    </div>
  );
}
