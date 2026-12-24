"use client";

import { Activity, CheckCircle2, Inbox, MessageCircleOff, Stethoscope } from "lucide-react";
import { useState } from "react";

import { cx } from "@/components/ui/cx";
import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorNotice } from "@/features/auth/ErrorNotice";
import { PLAN_LABELS, PLANS } from "@/features/plan/api";

import { useOpsData } from "../OpsData";
import { DeliveryBadge, KpiTile, Sparkline, StatusBadge } from "../ui";
import { Inspector } from "./Inspector";
import { lastActive } from "./lastActive";
import { cards, count, filtered, kpis, waitingLabel, weekShort, type PlanFilter, type StatusFilter } from "./model";

/**
 * M10-P2c (issue #102): the ops console's home, as mediease_ops_redesign.html draws it: four KPI
 * tiles, then the clinics (7 columns, newest first, filtered by the header search, status and
 * plan) beside the selected clinic's inspector (5 columns, sticky). OPS_ADMIN; a reviewer-only
 * account sees the applications waiting instead (their only figure).
 */
export function ClinicsScreen() {
  const { isAdmin, isReviewer, clinics, usage, refresh, query } = useOpsData();
  const [status, setStatus] = useState<StatusFilter>("ALL");
  const [plan, setPlan] = useState<PlanFilter>("ALL");
  const [selected, setSelected] = useState<string | null>(null);

  if (!isAdmin) {
    return (
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <WaitingTile />
      </div>
    );
  }
  if (clinics.status === "failed" || usage.status === "failed") {
    const error = clinics.status === "failed" ? clinics.error : usage.status === "failed" ? usage.error : null;
    return <ErrorNotice error={error} onRetry={refresh} />;
  }
  if (clinics.status !== "ready" || usage.status !== "ready") {
    return (
      <div className="space-y-6" aria-busy="true">
        <p role="status" className="sr-only">
          Loading clinics
        </p>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((n) => (
            <Skeleton key={n} className="h-24 rounded-xl" />
          ))}
        </div>
        <Skeleton className="h-96 rounded-xl" />
      </div>
    );
  }

  const figures = kpis(usage.data);
  const all = cards(clinics.data, usage.data);
  const shown = filtered(all, query, status, plan);
  const current = shown.find((card) => card.clinic.id === selected) ?? shown[0] ?? null;
  const labels = usage.data.weeks.map((week) => weekShort(week.start));

  return (
    <section className="space-y-6" aria-labelledby="clinics-heading">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiTile
          label="Active clinics"
          value={`${count(figures.active)} of ${count(figures.clinics)}`}
          sub="Used in the last 7 days"
          icon={<Activity className="size-4" />}
        />
        <KpiTile
          label="Visits (last 4 wks)"
          value={count(figures.visits)}
          sub={`${count(figures.prescriptions)} Rx · ${count(figures.bills)} bills →`}
          icon={<Stethoscope className="size-4" />}
          href="/ops/usage"
        />
        {isReviewer && <WaitingTile />}
        <KpiTile
          label="WhatsApp delivery"
          value={figures.notSent > 0 ? `${count(figures.notSent)} not sent` : "All sent"}
          sub={
            figures.switchedOff > 0
              ? `Switched off on ${figures.switchedOff} ${figures.switchedOff === 1 ? "clinic" : "clinics"}`
              : "Nothing held back in 4 weeks"
          }
          icon={<MessageCircleOff className="size-4" />}
          tone="neutral"
          href="/ops/messaging-costs"
        />
      </div>

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        <div className="min-w-0 space-y-4 lg:col-span-7">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div className="min-w-0">
              <h1 id="clinics-heading" className="text-2xl font-bold text-slate-900">
                Clinics
              </h1>
              <p className="text-sm text-slate-600">Newest first · select any clinic to manage plan, imports, or status.</p>
            </div>
            {/* Developer, 24 Dec 2026: on desktop the filters keep one line, flush with the cards'
                right edge, rather than wrapping beside the sub-line (the mockup's one flaw here). */}
            <div className="flex flex-wrap items-center gap-2 sm:shrink-0 sm:flex-nowrap sm:justify-end">
              <div role="group" aria-label="Status" className="inline-flex rounded-lg border border-line bg-surface-muted p-0.5">
                {(["ALL", "ACTIVE", "SUSPENDED"] as const).map((value) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={status === value}
                    onClick={() => setStatus(value)}
                    className={cx(
                      "rounded-md px-2.5 py-1 text-xs font-semibold",
                      status === value ? "bg-surface text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900",
                    )}
                  >
                    {value === "ALL" ? "All" : value === "ACTIVE" ? "Active" : "Suspended"}
                  </button>
                ))}
              </div>
              <select
                aria-label="Filter by plan"
                value={plan}
                onChange={(event) => setPlan(event.target.value as PlanFilter)}
                className="rounded-lg border border-slate-300 bg-surface px-2.5 py-1.5 text-xs font-semibold text-slate-900 focus:border-brand-700 focus:outline-none"
              >
                <option value="ALL">All plans</option>
                {PLANS.map((p) => (
                  <option key={p} value={p}>
                    {PLAN_LABELS[p]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {shown.length === 0 ? (
            <div className="rounded-xl border border-line bg-surface p-8 text-center">
              <p className="text-sm font-semibold text-slate-900">No matching clinics</p>
              <p className="mt-1 text-xs text-slate-600">Try clearing your search or status filter.</p>
            </div>
          ) : (
            <ul className="space-y-3" aria-label="Clinic list">
              {shown.map((card) => {
                const active = card.clinic.id === current?.clinic.id;
                return (
                  <li key={card.clinic.id}>
                    <button
                      type="button"
                      aria-pressed={active}
                      onClick={() => setSelected(card.clinic.id)}
                      className={cx(
                        "w-full rounded-xl border bg-surface p-4 text-left transition-all hover:border-brand-700/50",
                        active ? "border-brand-700 bg-brand-50 shadow-[0_0_0_1px_rgb(15_118_110/0.18),0_4px_14px_rgb(23_43_53/0.05)]" : "border-line",
                      )}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="truncate text-base font-bold text-slate-900">{card.clinic.name}</span>
                            <StatusBadge status={card.clinic.status} />
                          </div>
                          <p className="mt-0.5 font-mono text-xs text-slate-600">{card.clinic.slug}</p>
                        </div>
                        <div className="flex shrink-0 items-center gap-3">
                          <Sparkline values={card.weekly} labels={labels} />
                          <span className="rounded-lg border border-line bg-surface-muted px-2.5 py-1 text-xs font-semibold text-slate-900">
                            {card.clinic.subscription.plan_name}
                          </span>
                        </div>
                      </div>
                      <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 border-t border-line/80 pt-3 text-xs">
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-600">
                          <span>
                            <strong className="text-slate-900">{count(card.visits)}</strong> visits (4w)
                          </span>
                          <span>
                            <strong className="text-slate-900">{count(card.prescriptions)}</strong> Rx
                          </span>
                          <span>
                            Last active: <strong className="text-slate-900">{lastActive(card)}</strong>
                          </span>
                        </div>
                        <DeliveryBadge ok={card.delivery.ok} label={card.delivery.label} />
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <aside className="min-w-0 lg:sticky lg:top-21 lg:col-span-5" aria-label="Selected clinic">
          {current !== null && <Inspector card={current} labels={labels} weeks={usage.data.weeks} />}
        </aside>
      </div>
    </section>
  );
}

function WaitingTile() {
  const { waiting } = useOpsData();
  const items = waiting.status === "ready" ? waiting.data : null;
  return (
    <KpiTile
      label="Applications waiting"
      value={items === null ? "–" : count(items.length)}
      sub={items === null ? "Loading…" : waitingLabel(items)}
      icon={items !== null && items.length > 0 ? <Inbox className="size-4" /> : <CheckCircle2 className="size-4" />}
      tone="mint"
      href="/ops/applications"
    />
  );
}
