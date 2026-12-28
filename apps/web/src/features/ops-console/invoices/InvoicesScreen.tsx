"use client";

import { AlertTriangle, FilePlus2, ReceiptText } from "lucide-react";
import { useEffect, useId, useState } from "react";

import { cx } from "@/components/ui/cx";
import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorNotice } from "@/features/auth/ErrorNotice";
import { useSession } from "@/features/auth/SessionProvider";
import type { components } from "@/lib/api/schema";
import { sessionGet } from "@/lib/auth/refresh";
import { formatPaise } from "@/lib/format/money";

import { OpsHeading } from "../ui";
import { DraftMonthDialog } from "./DraftMonthDialog";
import { InvoiceInspector } from "./InvoiceInspector";

export type OpsInvoiceSummary = components["schemas"]["OpsInvoiceSummary"];
export type InvoiceStatus = components["schemas"]["InvoiceStatus"];

type Load = { readonly status: "loading" } | { readonly status: "ready"; readonly items: readonly OpsInvoiceSummary[] } | { readonly status: "failed"; readonly error: unknown };

export const STATUS_LABELS: Readonly<Record<InvoiceStatus, string>> = { DRAFT: "Draft", ISSUED: "Issued", PAID: "Paid", VOID: "Void", CANCELLED: "Cancelled" };

/** A void or cancelled invoice leaves its month free to be drafted again. */
const CLOSED: ReadonlySet<InvoiceStatus> = new Set(["VOID", "CANCELLED"]);

/** The months with invoices, newest first ("2026-12" before "2026-11"). */
export function monthsOf(items: readonly OpsInvoiceSummary[]): readonly string[] {
  return [...new Set(items.map((i) => i.period))].sort().reverse();
}

/** Anything for ops to look at before issuing (M8-P5 rule 3). */
export function checks(item: Pick<OpsInvoiceSummary, "unpriced_messages" | "unrecorded_messages">): string | null {
  const parts: string[] = [];
  if (item.unrecorded_messages > 0) parts.push(`${item.unrecorded_messages} priced ${item.unrecorded_messages === 1 ? "message" : "messages"} missing from the ledger`);
  if (item.unpriced_messages > 0) parts.push(`${item.unpriced_messages} ${item.unpriced_messages === 1 ? "message" : "messages"} not priced yet`);
  return parts.length === 0 ? null : parts.join("; ");
}

export function StateBadge({ status }: { status: InvoiceStatus }) {
  return (
    <span className="ops-invoice-state" data-state={status}>
      {STATUS_LABELS[status]}
    </span>
  );
}

/**
 * M8-P6 (FR-BIL-WA-02; Q8): *Billing → Invoices*. Every clinic's MediEase invoices for a month (the
 * latest with invoices first), each with its state, total and checks; the selected one in the
 * inspector with its lines, its PDF and the action its state allows. *Draft a month* drafts any
 * month that has ended for one clinic (a month before the job ran, or after a void). OPS_ADMIN,
 * as the API.
 */
export function InvoicesScreen() {
  const { endSession } = useSession();
  const monthId = useId();
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [month, setMonth] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [drafting, setDrafting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    sessionGet("/api/v1/ops/invoices", {}).then(
      ({ data }) => {
        if (!cancelled) setLoad({ status: "ready", items: data.items });
      },
      (failure: unknown) => {
        if (!cancelled && !endSession(failure)) setLoad({ status: "failed", error: failure });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [attempt, endSession]);

  const items = load.status === "ready" ? load.items : [];
  const months = monthsOf(items);
  const shownMonth = month !== null && months.includes(month) ? month : (months[0] ?? null);
  const shown = items.filter((i) => i.period === shownMonth);
  const current = shown.find((i) => i.id === selected) ?? shown[0] ?? null;
  const reload = () => setAttempt((n) => n + 1);

  return (
    <section className="space-y-6" aria-label="Invoices">
      <OpsHeading title="Invoices" sub="MediEase's monthly invoices to clinics. Prices include GST; no tax line while MediEase has no GSTIN.">
        {months.length > 0 && (
          <>
            <label htmlFor={monthId} className="text-sm font-semibold text-slate-600">
              Month
            </label>
            <select id={monthId} value={shownMonth ?? ""} onChange={(event) => setMonth(event.target.value)} className="ops-invoice-select">
              {months.map((m) => (
                <option key={m} value={m}>
                  {items.find((i) => i.period === m)?.month ?? m}
                </option>
              ))}
            </select>
          </>
        )}
        <button type="button" className="ops-invoice-primary" onClick={() => setDrafting(true)}>
          <FilePlus2 aria-hidden="true" className="size-4" />
          <span>Draft a month</span>
        </button>
      </OpsHeading>
      {drafting && (
        <DraftMonthDialog
          onClose={() => setDrafting(false)}
          onDrafted={(invoice) => {
            setDrafting(false);
            setMonth(invoice.period);
            setSelected(invoice.id);
            reload();
          }}
        />
      )}

      {load.status === "failed" ? (
        <ErrorNotice
          error={load.error}
          onRetry={() => {
            setLoad({ status: "loading" });
            reload();
          }}
        />
      ) : load.status === "loading" ? (
        <div aria-busy="true">
          <p role="status" className="sr-only">
            Loading invoices
          </p>
          <Skeleton className="h-48 rounded-xl" />
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-line bg-surface p-12 text-center">
          <div className="mx-auto mb-3 flex size-12 items-center justify-center rounded-full bg-slate-100 text-slate-800">
            <ReceiptText aria-hidden="true" className="size-6" />
          </div>
          <h2 className="text-lg font-semibold text-slate-900">No invoices yet.</h2>
          <p className="mx-auto mt-1 max-w-md text-sm text-slate-600">After each month ends, a draft appears here for every active clinic with something to charge. Use Draft a month for an earlier month.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-7">
            <ul className="space-y-2.5" aria-label={`Invoices for ${current?.month ?? ""}`}>
              {shown.map((item) => {
                const warning = checks(item);
                const active = current?.id === item.id;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      aria-pressed={active}
                      onClick={() => setSelected(item.id)}
                      className={cx("ops-invoice-row", active && "ops-invoice-row-active")}
                    >
                      <span className="min-w-0">
                        <span className="block truncate font-bold text-slate-900">{item.clinic_name}</span>
                        <span className="block text-xs text-slate-600">
                          {item.number ?? "Not numbered yet"}
                          {item.credit_number !== null && ` · cancelled by ${item.credit_number}`}
                        </span>
                      </span>
                      <span className="flex shrink-0 items-center gap-3">
                        {warning !== null && <AlertTriangle aria-label={warning} className="size-4 text-amber-700" />}
                        <StateBadge status={item.status} />
                        <span className="w-24 text-right font-semibold text-slate-900 tabular-nums">{formatPaise(item.total_paise)}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
          <aside className="min-w-0 lg:sticky lg:top-21 lg:col-span-5" aria-label="Selected invoice">
            {current !== null && (
              <InvoiceInspector
                key={`${current.id}:${current.status}`}
                summary={current}
                reopenable={CLOSED.has(current.status) && !shown.some((i) => i.clinic_id === current.clinic_id && !CLOSED.has(i.status))}
                onChanged={(id) => {
                  if (id !== undefined) setSelected(id);
                  reload();
                }}
              />
            )}
          </aside>
        </div>
      )}
    </section>
  );
}
