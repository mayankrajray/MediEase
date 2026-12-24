"use client";

import { Download, RefreshCw } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Fragment, useEffect, useState } from "react";

import { cx } from "@/components/ui/cx";
import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorNotice } from "@/features/auth/ErrorNotice";
import { useSession } from "@/features/auth/SessionProvider";
import { byActivity, downloadCsv, formatCount, inWeeks, lastActiveLabel, METRICS, usageCsv, weekLabel, type UsageRow } from "@/features/ops/usage";
import { sessionGet } from "@/lib/auth/refresh";

import { delivery, people } from "../clinics/model";
import { updatedLabel, type OpsUsage } from "../OpsData";
import { DeliveryBadge, OpsHeading, Sparkline, StatusBadge, useOpsToast } from "../ui";
import { VisitsChart, type Series } from "./VisitsChart";

const WINDOWS = ["4", "8", "12"] as const;
type Window = (typeof WINDOWS)[number];

type Load = { readonly status: "loading" } | { readonly status: "ready"; readonly usage: OpsUsage } | { readonly status: "failed"; readonly error: unknown };

const SINCE = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" });
const RANGE_DAY = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
const RANGE_END = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** The week with the most visits across clinics, for the chart's *Peak week* chip. */
export function peakWeek(usage: OpsUsage): { readonly label: string; readonly visits: number } | null {
  let best: { label: string; visits: number } | null = null;
  usage.weeks.forEach((week, i) => {
    const visits = usage.clinics.reduce((sum, row) => sum + (row.weeks[i]?.counts.visits ?? 0), 0);
    if (visits > 0 && (best === null || visits > best.visits)) best = { label: weekLabel(week.start), visits };
  });
  return best;
}

/** One series per clinic with visits in the weeks shown, busiest first. */
export function chartSeries(rows: readonly UsageRow[]): Series[] {
  return rows
    .map((row) => ({ name: row.name, values: row.weeks.map((week) => week.counts.visits) }))
    .filter((s) => s.values.some((v) => v > 0))
    .sort((a, b) => b.values.reduce((x, y) => x + y, 0) - a.values.reduce((x, y) => x + y, 0));
}

/**
 * M10-P2c (issue #102): Clinic usage as mediease_ops_redesign.html draws it (FR-OPS-03, spec
 * ops-clinic-usage): the window (4 / 8 / 12 weeks), *Refresh* and *Download CSV*; five tiles; the
 * *Visits by week across clinics* chart with its peak week; and the table, active clinics first,
 * where *Details* opens a clinic's week-by-week counts with its own CSV. Counts only.
 */
export function UsageScreen() {
  const { endSession } = useSession();
  const toast = useOpsToast();
  const params = useSearchParams();
  const [weeks, setWeeks] = useState<Window>("4");
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  // "Full usage →" from a clinic's inspector opens that clinic's details.
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set(params.get("clinic") ? [params.get("clinic") as string] : []));

  useEffect(() => {
    let cancelled = false;
    sessionGet("/api/v1/ops/clinic-usage", { query: { weeks } }).then(
      ({ data }) => {
        if (!cancelled) setLoad({ status: "ready", usage: data });
      },
      (failure: unknown) => {
        if (!cancelled && !endSession(failure)) setLoad({ status: "failed", error: failure });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [weeks, attempt, endSession]);

  const usage = load.status === "ready" ? load.usage : null;
  const rows = usage === null ? [] : [...usage.clinics].sort(byActivity);
  const windowLabel = `Last ${weeks} weeks`;

  return (
    <section className="space-y-6" aria-label="Clinic usage">
      <OpsHeading
        title="Clinic usage"
        sub={`How each clinic uses MediEase, week by week. Counts only, no patient details.${usage ? ` Updated ${updatedLabel(usage.generated_at)}.` : ""}`}
      >
        <div role="group" aria-label="Weeks shown" className="inline-flex rounded-lg border border-line bg-surface p-1">
          {WINDOWS.map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={weeks === value}
              onClick={() => setWeeks(value)}
              className={cx(
                "rounded-md px-3 py-1 text-sm font-semibold",
                weeks === value ? "bg-primary text-white" : "text-slate-600 hover:text-slate-900",
              )}
            >
              {value} weeks
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => {
            setAttempt((n) => n + 1);
            toast("Clinic usage refreshed");
          }}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-surface px-3 py-1.5 text-sm font-semibold text-slate-900 transition-colors hover:bg-surface-muted"
        >
          <RefreshCw aria-hidden="true" className="size-4" />
          <span>Refresh</span>
        </button>
        <button
          type="button"
          disabled={usage === null}
          onClick={() => {
            if (usage === null) return;
            downloadCsv("mediease-clinic-usage.csv", usageCsv(usage, rows));
            toast("Downloaded mediease-clinic-usage.csv");
          }}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-surface px-3 py-1.5 text-sm font-semibold text-slate-900 transition-colors hover:bg-surface-muted disabled:cursor-not-allowed"
        >
          <Download aria-hidden="true" className="size-4" />
          <span>Download CSV</span>
        </button>
      </OpsHeading>

      {load.status === "failed" ? (
        <ErrorNotice error={load.error} onRetry={() => setAttempt((n) => n + 1)} />
      ) : usage === null ? (
        <div className="space-y-6" aria-busy="true">
          <p role="status" className="sr-only">
            Loading clinic usage
          </p>
          <Skeleton className="h-24 rounded-xl" />
          <Skeleton className="h-80 rounded-xl" />
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-5">
            <Tile label="Active clinics" value={`${formatCount(usage.summary.active_clinics)} of ${formatCount(usage.summary.clinics)}`} sub="Used in the last 7 days" />
            {METRICS.filter((m) => m.key !== "appointments").map((m, i, all) => (
              <Tile
                key={m.key}
                label={m.label}
                value={formatCount(usage.summary.totals[m.key])}
                sub={windowLabel}
                {...(i === all.length - 1 ? { wide: true } : {})}
              />
            ))}
          </div>

          <ChartCard usage={usage} rows={rows} />

          <div className="overflow-hidden rounded-xl border border-line bg-surface">
            <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
              <h2 className="text-base font-semibold text-slate-900">Each clinic&apos;s usage, active clinics first</h2>
              <span className="hidden text-xs text-slate-500 sm:inline">Click Details to inspect week-by-week totals</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-line bg-surface-muted text-xs font-semibold text-slate-600">
                    {["Clinic", "Last active", "People", "Visits by week", "Prescriptions", "Delivery"].map((h) => (
                      <th key={h} scope="col" className="px-4 py-3">
                        {h}
                      </th>
                    ))}
                    <th scope="col" className="px-4 py-3 text-right">
                      Details
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line text-sm">
                  {rows.map((row) => {
                    const isOpen = open.has(row.clinic_id);
                    const weekly = row.weeks.map((w) => w.counts.visits);
                    const health = delivery(row);
                    return (
                      <Fragment key={row.clinic_id}>
                        <tr className="transition-colors hover:bg-canvas/70">
                          <td className="px-4 py-3.5">
                            <div className="flex items-center gap-2">
                              <span className="whitespace-nowrap font-bold text-slate-900">{row.name}</span>
                              <StatusBadge status={row.status} />
                            </div>
                            <span className="font-mono text-xs text-slate-500">{row.slug}</span>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3.5">
                            <div className="font-medium text-slate-900">{row.last_active_at ? lastActiveLabel(row.last_active_at, row.timezone) : "Never"}</div>
                            <div className="text-xs text-slate-500">{row.active_this_week ? "Active this week" : "Not active this week"}</div>
                          </td>
                          <td className="px-4 py-3.5 text-xs text-slate-600 whitespace-nowrap">{people(row)}</td>
                          <td className="px-4 py-3.5">
                            <div className="flex items-center gap-3">
                              <Sparkline values={weekly} labels={usage.weeks.map((w) => weekLabel(w.start))} />
                              <div>
                                <div className="font-bold text-slate-900">{formatCount(inWeeks(row, "visits"))}</div>
                                <div className="whitespace-nowrap text-[11px] text-slate-500">{weekly.join(" / ")}</div>
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3.5 font-bold text-slate-900">{formatCount(inWeeks(row, "prescriptions"))}</td>
                          <td className="px-4 py-3.5">
                            <DeliveryBadge ok={health.ok} label={health.label} />
                            <div className="mt-0.5 whitespace-nowrap text-[11px] text-slate-500">{health.note}</div>
                          </td>
                          <td className="px-4 py-3.5 text-right">
                            <button
                              type="button"
                              aria-expanded={isOpen}
                              aria-label={`${isOpen ? "Hide" : "Details"} for ${row.name}`}
                              onClick={() =>
                                setOpen((now) => {
                                  const next = new Set(now);
                                  if (next.has(row.clinic_id)) next.delete(row.clinic_id);
                                  else next.add(row.clinic_id);
                                  return next;
                                })
                              }
                              className="rounded-lg border border-slate-300 bg-surface px-2.5 py-1 text-xs font-semibold text-brand-800 transition-colors hover:bg-brand-50"
                            >
                              {isOpen ? "Hide" : "Details"}
                            </button>
                          </td>
                        </tr>
                        {isOpen && (
                          <tr className="bg-canvas">
                            <td colSpan={7} className="p-4 sm:p-5">
                              <Details usage={usage} row={row} />
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </section>
  );
}

function Tile({ label, value, sub, wide = false }: { label: string; value: string; sub: string; wide?: boolean }) {
  return (
    <div className={cx("rounded-xl border border-line bg-surface p-4", wide && "col-span-2 sm:col-span-1")}>
      <p className="text-xs font-semibold text-slate-600">{label}</p>
      <p className="mt-1 text-2xl font-bold text-slate-900">{value}</p>
      <p className="mt-1 text-xs text-slate-500">{sub}</p>
    </div>
  );
}

function ChartCard({ usage, rows }: { usage: OpsUsage; rows: readonly UsageRow[] }) {
  const first = usage.weeks[0];
  const last = usage.weeks.at(-1);
  const range =
    first && last ? `${RANGE_DAY.format(new Date(`${first.start}T00:00:00Z`))} – ${RANGE_END.format(new Date(`${last.end}T00:00:00Z`))}` : "";
  const peak = peakWeek(usage);
  return (
    <div className="rounded-xl border border-line bg-surface p-5">
      <div className="mb-4 flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Visits by week across clinics</h2>
          <p className="text-xs text-slate-600">{range} · grouped weekly comparison</p>
        </div>
        {peak !== null && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-surface-muted px-2.5 py-1 text-xs font-medium text-slate-600">
            Peak week: {peak.label} ({formatCount(peak.visits)} visits)
          </span>
        )}
      </div>
      <VisitsChart weeks={usage.weeks.map((w) => weekLabel(w.start))} series={chartSeries(rows)} caption={`Visits by week, ${range}`} />
    </div>
  );
}

function Details({ usage, row }: { usage: OpsUsage; row: UsageRow }) {
  const toast = useOpsToast();
  const filename = `${row.slug}-usage.csv`;
  return (
    <div>
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-slate-900">{row.name}, week by week</h3>
        <button
          type="button"
          onClick={() => {
            downloadCsv(filename, usageCsv(usage, [row]));
            toast(`Downloaded ${filename}`);
          }}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-surface px-2.5 py-1 text-xs font-semibold text-slate-900 hover:bg-surface-muted"
        >
          <Download aria-hidden="true" className="size-3.5" />
          <span>Download CSV</span>
        </button>
      </div>
      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          ["On MediEase since", SINCE.format(new Date(row.created_at))],
          ["Owners", String(row.staff.owners)],
          ["Doctors", String(row.staff.doctors)],
          ["Front desk", String(row.staff.front_desk)],
        ].map(([label, value]) => (
          <div key={label} className="rounded-lg border border-line bg-surface px-3 py-2">
            <span className="block text-xs text-slate-500">{label}</span>
            <span className="text-sm font-bold text-slate-900">{value}</span>
          </div>
        ))}
      </div>
      <div className="overflow-x-auto rounded-lg border border-line bg-surface">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-line bg-surface-muted text-slate-600">
              <th scope="col" className="px-3 py-2">
                Week
              </th>
              {METRICS.map((m) => (
                <th key={m.key} scope="col" className="px-3 py-2">
                  {m.short}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {row.weeks.map((week, i) => (
              <tr key={week.start} className="text-slate-900">
                <td className="px-3 py-2">
                  {weekLabel(week.start)}
                  {i === row.weeks.length - 1 ? " (this week)" : ""}
                </td>
                {METRICS.map((m) => (
                  <td key={m.key} className="px-3 py-2">
                    {formatCount(week.counts[m.key])}
                  </td>
                ))}
              </tr>
            ))}
            <tr className="bg-brand-50/60 font-bold text-slate-900">
              <td className="px-3 py-2">All time</td>
              {METRICS.map((m) => (
                <td key={m.key} className="px-3 py-2">
                  {formatCount(row.totals[m.key])}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}
