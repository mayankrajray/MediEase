"use client";

import { MessageSquareDashed } from "lucide-react";
import { Fragment, useEffect, useId, useState } from "react";

import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorNotice } from "@/features/auth/ErrorNotice";
import { useSession } from "@/features/auth/SessionProvider";
import { CHANNEL_LABELS } from "@/features/reminders/labels";
import type { GetResponse } from "@/lib/api/client";
import { sessionGet } from "@/lib/auth/refresh";
import { formatPaise } from "@/lib/format/money";

import { count, kpis } from "../clinics/model";
import { useOpsData } from "../OpsData";
import { OpsHeading } from "../ui";

type Costs = GetResponse<"/api/v1/ops/messaging-costs">;
type Load = { readonly status: "loading" } | { readonly status: "ready"; readonly costs: Costs } | { readonly status: "failed"; readonly error: unknown };

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/** This month in India: the pilot runs in one region (M5-P6 decision 6A). */
export function currentMonth(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit" }).formatToParts(now);
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}`;
}

/** "December 2026" for "2026-12". */
export function monthName(month: string): string {
  const [year, m] = month.split("-").map(Number);
  return new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(year ?? 2000, (m ?? 1) - 1, 1)));
}

/**
 * M10-P2c (issue #102): Messaging costs as mediease_ops_redesign.html draws it (spec R18; M5-P5
 * decision 7A): the month; three tiles: the billable total (excluding GST), the messages that month
 * and WhatsApp paused (clinics with messages not sent in four weeks, from the usage report); then
 * each clinic's messages and cost by channel, or the empty state naming the month.
 */
export function CostsScreen() {
  const { endSession } = useSession();
  const { usage } = useOpsData();
  const monthId = useId();
  const [month, setMonth] = useState(currentMonth);
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!MONTH.test(month)) return;
    let cancelled = false;
    sessionGet("/api/v1/ops/messaging-costs", { query: { month } }).then(
      ({ data }) => {
        if (!cancelled) setLoad({ status: "ready", costs: data });
      },
      (failure: unknown) => {
        if (!cancelled && !endSession(failure)) setLoad({ status: "failed", error: failure });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [month, attempt, endSession]);

  const name = monthName(month);
  const costs = load.status === "ready" ? load.costs : null;
  const messages = costs?.clinics.reduce((sum, clinic) => sum + clinic.messages, 0) ?? 0;
  const paused = usage.status === "ready" ? kpis(usage.data) : null;

  return (
    <section className="space-y-6" aria-label="Messaging costs">
      <OpsHeading title="Messaging costs" sub="Per clinic, excluding GST. A message is priced once its delivery is reported.">
        <label htmlFor={monthId} className="text-sm font-semibold text-slate-600">
          Month
        </label>
        <input
          id={monthId}
          type="month"
          value={month}
          onChange={(event) => {
            if (!MONTH.test(event.target.value)) return;
            setLoad({ status: "loading" });
            setMonth(event.target.value);
          }}
          className="rounded-lg border border-slate-300 bg-surface px-3 py-1.5 text-sm font-semibold text-slate-900 focus:border-brand-700 focus:outline-none"
        />
      </OpsHeading>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Tile label="Billable total (excl. GST)" value={costs ? formatPaise(costs.cost_paise) : "–"} sub={name} />
        <Tile label="Delivered messages" value={costs ? count(messages) : "–"} sub="Reported by provider" />
        <Tile
          label="WhatsApp paused"
          value={paused ? `${paused.switchedOff} ${paused.switchedOff === 1 ? "clinic" : "clinics"}` : "–"}
          sub={paused ? `${count(paused.notSent)} messages not sent in last 4 wks` : "Loading…"}
        />
      </div>

      {load.status === "failed" ? (
        <ErrorNotice
          error={load.error}
          onRetry={() => {
            setLoad({ status: "loading" });
            setAttempt((n) => n + 1);
          }}
        />
      ) : costs === null ? (
        <div aria-busy="true">
          <p role="status" className="sr-only">
            Loading costs
          </p>
          <Skeleton className="h-48 rounded-xl" />
        </div>
      ) : costs.clinics.length === 0 ? (
        <div className="rounded-xl border border-line bg-surface p-12 text-center">
          <div className="mx-auto mb-3 flex size-12 items-center justify-center rounded-full bg-slate-100 text-slate-800">
            <MessageSquareDashed aria-hidden="true" className="size-6" />
          </div>
          <h2 className="text-lg font-semibold text-slate-900">No messages were sent in this month.</h2>
          <p className="mx-auto mt-1 max-w-md text-sm text-slate-600">
            Once clinics switch WhatsApp delivery on and delivery receipts are reported for{" "}
            <span className="font-semibold text-slate-900">{name}</span>, per-clinic costs will appear here.
          </p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-line bg-surface">
          <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
            <h2 className="text-base font-semibold text-slate-900">Each clinic&apos;s messages in {name}</h2>
            <span className="text-xs text-slate-500">Excluding GST</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <caption className="sr-only">Messaging costs per clinic and channel</caption>
              <thead>
                <tr className="border-b border-line bg-surface-muted text-xs font-semibold text-slate-600">
                  {["Clinic", "Channel", "Messages", "Not priced yet"].map((h) => (
                    <th key={h} scope="col" className="px-4 py-3">
                      {h}
                    </th>
                  ))}
                  <th scope="col" className="px-4 py-3 text-right">
                    Cost
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {costs.clinics.map((clinic) => (
                  <Fragment key={clinic.clinic_id}>
                    <tr className="bg-canvas/60">
                      <th scope="row" className="px-4 py-3 font-bold text-slate-900">
                        {clinic.clinic_name}
                      </th>
                      <td className="px-4 py-3 text-slate-600">All channels</td>
                      <td className="px-4 py-3 font-semibold text-slate-900">{count(clinic.messages)}</td>
                      <td className="px-4 py-3 text-slate-600">{count(clinic.unpriced)}</td>
                      <td className="px-4 py-3 text-right font-bold text-slate-900">{formatPaise(clinic.cost_paise)}</td>
                    </tr>
                    {clinic.channels.map((channel) => (
                      <tr key={channel.channel}>
                        <td className="px-4 py-2.5" />
                        <td className="px-4 py-2.5 text-slate-600">{CHANNEL_LABELS[channel.channel]}</td>
                        <td className="px-4 py-2.5 text-slate-900">{count(channel.messages)}</td>
                        <td className="px-4 py-2.5 text-slate-600">{count(channel.unpriced)}</td>
                        <td className="px-4 py-2.5 text-right text-slate-900">{formatPaise(channel.cost_paise)}</td>
                      </tr>
                    ))}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}

function Tile({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="rounded-xl border border-line bg-surface p-4">
      <p className="text-xs font-semibold text-slate-600">{label}</p>
      <p className="mt-1 text-2xl font-bold text-slate-900">{value}</p>
      <p className="mt-1 text-xs text-slate-500">{sub}</p>
    </div>
  );
}
