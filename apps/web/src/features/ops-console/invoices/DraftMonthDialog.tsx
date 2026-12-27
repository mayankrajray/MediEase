"use client";

import { useId, useState, type FormEvent } from "react";

import { ErrorNotice } from "@/features/auth/ErrorNotice";
import { useSession } from "@/features/auth/SessionProvider";
import { ApiError } from "@/lib/api/client";
import { sessionPost } from "@/lib/auth/refresh";

import { useOpsData } from "../OpsData";
import { OpsDialog, useOpsToast } from "../ui";

// The platform runs in India (M5-P6 decision 6A); the list of months ends where ops are.
const OPS_ZONE = "Asia/Kolkata";

export interface EndedMonth {
  /** `YYYY-MM`, as the API takes it. */
  readonly period: string;
  /** "November 2026". */
  readonly label: string;
}

/** The `count` months before the one `now` falls in (India), newest first. */
export function endedMonths(now: Date, count = 12): readonly EndedMonth[] {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: OPS_ZONE, year: "numeric", month: "2-digit" }).formatToParts(now);
  const year = Number(parts.find((p) => p.type === "year")?.value);
  const month = Number(parts.find((p) => p.type === "month")?.value);
  const label = new Intl.DateTimeFormat("en-IN", { timeZone: "UTC", month: "long", year: "numeric" });
  return Array.from({ length: count }, (_, i) => {
    // Date.UTC rolls a month of 0 or less back into the year before.
    const first = new Date(Date.UTC(year, month - 2 - i, 1));
    const period = `${first.getUTCFullYear()}-${String(first.getUTCMonth() + 1).padStart(2, "0")}`;
    return { period, label: label.format(first) };
  });
}

type Problem = { readonly kind: "nothing" } | { readonly kind: "not-ended" } | { readonly kind: "other"; readonly error: unknown };

/**
 * M8 (FR-BIL-WA-02; Q8, rule 5): *Draft a month*. Ops pick a clinic and a month that has ended, and
 * the API drafts it as the month-end job would (`POST /ops/clinics/{id}/invoices`, audited as
 * `invoice.drafted`). The draft is then checked and issued in the inspector as any other.
 */
export function DraftMonthDialog({ onClose, onDrafted }: { onClose: () => void; onDrafted: (invoice: { readonly id: string; readonly period: string }) => void }) {
  const { endSession } = useSession();
  const toast = useOpsToast();
  const { clinics } = useOpsData();
  const clinicId = useId();
  const monthId = useId();
  const [months] = useState(() => endedMonths(new Date()));
  const [chosenClinic, setChosenClinic] = useState("");
  const [period, setPeriod] = useState(months[0]?.period ?? "");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);

  const options = clinics.status === "ready" ? [...clinics.data].sort((a, b) => a.name.localeCompare(b.name)) : [];
  const clinic = options.find((c) => c.id === chosenClinic) ?? options[0];
  const month = months.find((m) => m.period === period);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || clinic === undefined || month === undefined) return;
    setBusy(true);
    setProblem(null);
    try {
      const { data } = await sessionPost("/api/v1/ops/clinics/{clinic_id}/invoices", { period: month.period }, { pathParams: { clinic_id: clinic.id } });
      toast(`Drafted ${month.label} for ${clinic.name}`);
      onDrafted({ id: data.id, period: data.period });
    } catch (failure) {
      if (failure instanceof ApiError && failure.code === "SUB_NOTHING_TO_INVOICE") setProblem({ kind: "nothing" });
      else if (failure instanceof ApiError && failure.code === "SUB_MONTH_NOT_ENDED") setProblem({ kind: "not-ended" });
      else if (!endSession(failure)) setProblem({ kind: "other", error: failure });
    } finally {
      setBusy(false);
    }
  }

  return (
    <OpsDialog title="Draft a month" onClose={onClose}>
      <form onSubmit={(event) => void submit(event)} className="space-y-4 p-6" noValidate>
        <p className="text-sm text-slate-900">
          Draft an invoice for a month that has ended, the way the month-end job does. You check and issue it afterwards; nobody is told until you issue it.
        </p>
        {clinics.status === "failed" ? (
          <ErrorNotice error={clinics.error} />
        ) : clinics.status !== "ready" ? (
          <p role="status">Loading the clinics…</p>
        ) : options.length === 0 ? (
          <p>There are no clinics yet.</p>
        ) : (
          <>
            <div>
              <label htmlFor={clinicId} className="mb-1 block text-sm font-semibold text-slate-900">
                Clinic
              </label>
              <select
                id={clinicId}
                data-autofocus
                value={clinic?.id ?? ""}
                onChange={(event) => {
                  setChosenClinic(event.target.value);
                  setProblem(null);
                }}
                className="ops-invoice-select w-full"
              >
                {options.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor={monthId} className="mb-1 block text-sm font-semibold text-slate-900">
                Month
              </label>
              <select
                id={monthId}
                value={period}
                onChange={(event) => {
                  setPeriod(event.target.value);
                  setProblem(null);
                }}
                className="ops-invoice-select w-full"
              >
                {months.map((m) => (
                  <option key={m.period} value={m.period}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
            <p className="text-xs text-slate-600">
              The clinic&apos;s current plan is charged for the whole month. WhatsApp and SMS are charged only for messages MediEase recorded; a month in the trial owes
              nothing.
            </p>
          </>
        )}
        {problem?.kind === "nothing" && (
          <p role="alert" className="ops-invoice-warning">
            Nothing was drafted. {clinic?.name} already has an open invoice for {month?.label} (void it to draft the month again), or there is nothing to charge,
            for example because the month was in the trial.
          </p>
        )}
        {problem?.kind === "not-ended" && (
          <p role="alert" className="ops-invoice-warning">
            {month?.label} has not ended yet where {clinic?.name} is. Try again after the month ends.
          </p>
        )}
        {problem?.kind === "other" && <ErrorNotice error={problem.error} />}
        <div className="flex items-center justify-end gap-2.5 pt-2">
          <button type="button" onClick={onClose} className="ops-invoice-secondary">
            Go back
          </button>
          <button type="submit" disabled={busy || clinic === undefined} className="ops-invoice-primary">
            {busy ? "Drafting…" : "Draft the invoice"}
          </button>
        </div>
      </form>
    </OpsDialog>
  );
}
