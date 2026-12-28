"use client";

import { Ban, Download, FileCheck2, RotateCcw, Send, Trash2 } from "lucide-react";
import { useEffect, useId, useState, type FormEvent } from "react";

import { ErrorNotice } from "@/features/auth/ErrorNotice";
import { useSession } from "@/features/auth/SessionProvider";
import { formatDate, openPdf } from "@/features/invoices/api";
import { fetchPdfAt } from "@/features/prescriptions/api";
import type { components } from "@/lib/api/schema";
import { sessionGet, sessionPost } from "@/lib/auth/refresh";
import { formatPaise } from "@/lib/format/money";

import { OpsDialog, useOpsToast } from "../ui";
import { checks, StateBadge, type OpsInvoiceSummary } from "./InvoicesScreen";

type OpsInvoice = components["schemas"]["OpsInvoice"];
type Dialog = "issue" | "pay" | "void" | "cancel" | null;

// The platform runs in India (M5-P6 decision 6A); ops read dates there.
const OPS_ZONE = "Asia/Kolkata";

/**
 * M8-P6: the selected invoice. Its lines and total, the checks, *PDF* (a draft's is a preview),
 * then what its state allows: a draft *Issue…* or *Void…*, an issued one *Mark paid…* (asks for
 * the UPI reference), an issued or paid one *Cancel with credit note…* (asks for the reason), a
 * void or cancelled month *Draft again*. Issuing and voiding ask to confirm. A cancelled one shows
 * its credit note and both PDFs. Every action is the ops API (OPS_ADMIN), audited there.
 */
export function InvoiceInspector({
  summary,
  reopenable,
  onChanged,
}: {
  summary: OpsInvoiceSummary;
  reopenable: boolean;
  onChanged: (selectId?: string) => void;
}) {
  const { endSession } = useSession();
  const toast = useOpsToast();
  const [invoice, setInvoice] = useState<OpsInvoice | null>(null);
  const [problem, setProblem] = useState<unknown>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    sessionGet("/api/v1/ops/invoices/{invoice_id}", { pathParams: { invoice_id: summary.id } }).then(
      ({ data }) => {
        if (!cancelled) setInvoice(data);
      },
      (failure: unknown) => {
        if (!cancelled && !endSession(failure)) setProblem(failure);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [summary.id, endSession]);

  async function act(run: () => Promise<{ readonly id: string }>, done: string) {
    setBusy(true);
    setProblem(null);
    try {
      const changed = await run();
      setDialog(null);
      toast(done);
      onChanged(changed.id);
    } catch (failure) {
      if (!endSession(failure)) setProblem(failure);
    } finally {
      setBusy(false);
    }
  }

  const path = { pathParams: { invoice_id: summary.id } };
  const issue = () =>
    act(async () => (await sessionPost("/api/v1/ops/invoices/{invoice_id}/issue", undefined, path)).data, `Issued the invoice to ${summary.clinic_name}`);
  const voidIt = () =>
    act(async () => (await sessionPost("/api/v1/ops/invoices/{invoice_id}/void", undefined, path)).data, `Discarded the draft for ${summary.clinic_name}`);
  const pay = (reference: string) =>
    act(
      async () => (await sessionPost("/api/v1/ops/invoices/{invoice_id}/mark-paid", { reference }, path)).data,
      `Marked ${summary.number ?? "the invoice"} paid`,
    );
  const cancel = (reason: string) =>
    act(
      async () => (await sessionPost("/api/v1/ops/invoices/{invoice_id}/cancel", { reason }, path)).data,
      `Cancelled ${summary.number ?? "the invoice"} with a credit note`,
    );
  const redraft = () =>
    act(
      async () =>
        (await sessionPost("/api/v1/ops/clinics/{clinic_id}/invoices", { period: summary.period }, { pathParams: { clinic_id: summary.clinic_id } })).data,
      `Drafted ${summary.month} again for ${summary.clinic_name}`,
    );

  const warning = checks(summary);
  return (
    <div className="overflow-hidden rounded-xl border border-line bg-surface shadow-sm">
      <div className="border-b border-line bg-surface-muted/40 p-5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-bold text-slate-900">{summary.clinic_name}</h2>
          <StateBadge status={summary.status} />
        </div>
        <p className="mt-1 text-sm text-slate-600">
          {summary.month}
          {summary.number !== null && ` · ${summary.number}`}
        </p>
      </div>
      <div className="space-y-4 p-5">
        {warning !== null && (
          <p className="ops-invoice-warning" role="note">
            Check before issuing: {warning}.
          </p>
        )}
        {invoice === null && problem === null && <p role="status">Loading the invoice…</p>}
        {invoice !== null && (
          <table className="w-full border-collapse text-sm">
            <caption className="sr-only">{`Lines of the invoice to ${summary.clinic_name} for ${summary.month}`}</caption>
            <thead>
              <tr className="border-b border-line text-xs font-semibold text-slate-600">
                <th scope="col" className="py-2 text-left">
                  Item
                </th>
                <th scope="col" className="py-2 pl-3 text-right">
                  Qty
                </th>
                <th scope="col" className="py-2 pl-3 text-right">
                  Amount
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {invoice.lines.map((line) => (
                <tr key={line.position}>
                  <td className="py-2 pr-2 text-slate-900">{line.description}</td>
                  <td className="py-2 pl-3 text-right tabular-nums text-slate-700">{line.quantity}</td>
                  <td className="py-2 pl-3 text-right whitespace-nowrap tabular-nums text-slate-900">{formatPaise(line.amount_paise)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-line-strong">
                <th scope="row" colSpan={2} className="py-2 text-left font-bold text-slate-900">
                  Total
                </th>
                <td className="py-2 text-right font-bold tabular-nums text-slate-900">{formatPaise(invoice.total_paise)}</td>
              </tr>
            </tfoot>
          </table>
        )}
        {invoice !== null && invoice.status === "PAID" && invoice.paid_at !== null && (
          <p className="text-sm text-slate-700">
            Paid on {formatDate(invoice.paid_at, OPS_ZONE)}, UPI ref <strong className="text-slate-900">{invoice.paid_reference}</strong>.
          </p>
        )}
        {invoice?.credit_note != null && (
          <p className="ops-invoice-note" role="note">
            Cancelled in full by credit note <strong>{invoice.credit_note.number}</strong> on {formatDate(invoice.credit_note.issued_at, OPS_ZONE)}.
            <span className="block">Reason: {invoice.credit_note.reason}</span>
          </p>
        )}
        {problem !== null && <ErrorNotice error={problem} />}

        <div className="flex flex-wrap items-center gap-2.5 border-t border-line pt-4">
          {summary.status !== "VOID" && (
            <button
              type="button"
              className="ops-invoice-secondary"
              onClick={() =>
                openPdf(fetchPdfAt(`/api/v1/ops/invoices/${encodeURIComponent(summary.id)}/invoice.pdf`, undefined), `invoice-${summary.period}.pdf`, (failure) => {
                  if (!endSession(failure)) setProblem(failure);
                })
              }
            >
              <Download aria-hidden="true" className="size-4" />
              <span>{summary.status === "DRAFT" ? "Preview PDF" : "PDF"}</span>
            </button>
          )}
          {summary.status === "CANCELLED" && (
            <button
              type="button"
              className="ops-invoice-secondary"
              onClick={() =>
                openPdf(
                  fetchPdfAt(`/api/v1/ops/invoices/${encodeURIComponent(summary.id)}/credit-note.pdf`, undefined),
                  `credit-note-${summary.period}.pdf`,
                  (failure) => {
                    if (!endSession(failure)) setProblem(failure);
                  },
                )
              }
            >
              <Download aria-hidden="true" className="size-4" />
              <span>Credit note PDF</span>
            </button>
          )}
          {summary.status === "DRAFT" && (
            <>
              <button type="button" className="ops-invoice-primary" onClick={() => setDialog("issue")}>
                <Send aria-hidden="true" className="size-4" />
                <span>Issue…</span>
              </button>
              <button type="button" className="ops-invoice-secondary" onClick={() => setDialog("void")}>
                <Trash2 aria-hidden="true" className="size-4" />
                <span>Void…</span>
              </button>
            </>
          )}
          {summary.status === "ISSUED" && (
            <button type="button" className="ops-invoice-primary" onClick={() => setDialog("pay")}>
              <FileCheck2 aria-hidden="true" className="size-4" />
              <span>Mark paid…</span>
            </button>
          )}
          {(summary.status === "ISSUED" || summary.status === "PAID") && (
            <button type="button" className="ops-invoice-secondary" onClick={() => setDialog("cancel")}>
              <Ban aria-hidden="true" className="size-4" />
              <span>Cancel with credit note…</span>
            </button>
          )}
          {(summary.status === "VOID" || summary.status === "CANCELLED") && reopenable && (
            <button type="button" className="ops-invoice-primary" disabled={busy} onClick={() => void redraft()}>
              <RotateCcw aria-hidden="true" className="size-4" />
              <span>Draft again</span>
            </button>
          )}
        </div>
      </div>

      {dialog === "issue" && (
        <ConfirmDialog
          title={`Issue the invoice to ${summary.clinic_name}`}
          body={`It is numbered and can no longer change. The clinic's owners are told in the app and by email. Total ${formatPaise(summary.total_paise)} for ${summary.month}.`}
          confirm="Issue the invoice"
          busy={busy}
          onClose={() => setDialog(null)}
          onConfirm={() => void issue()}
        />
      )}
      {dialog === "void" && (
        <ConfirmDialog
          title={`Void the draft for ${summary.clinic_name}`}
          body={`The draft for ${summary.month} is discarded and nobody is told. You can draft the month again later.`}
          confirm="Void the draft"
          busy={busy}
          onClose={() => setDialog(null)}
          onConfirm={() => void voidIt()}
        />
      )}
      {dialog === "pay" && <PaidDialog summary={summary} busy={busy} onClose={() => setDialog(null)} onPaid={(reference) => void pay(reference)} />}
      {dialog === "cancel" && <CancelDialog summary={summary} busy={busy} onClose={() => setDialog(null)} onCancel={(reason) => void cancel(reason)} />}
    </div>
  );
}

function ConfirmDialog({
  title,
  body,
  confirm,
  busy,
  onClose,
  onConfirm,
}: {
  title: string;
  body: string;
  confirm: string;
  busy: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
    <OpsDialog title={title} onClose={onClose}>
      <div className="space-y-4 p-6">
        <p className="text-sm text-slate-900">{body}</p>
        <div className="flex items-center justify-end gap-2.5 pt-2">
          <button type="button" onClick={onClose} className="ops-invoice-secondary">
            Go back
          </button>
          <button type="button" data-autofocus disabled={busy} onClick={onConfirm} className="ops-invoice-primary">
            {busy ? "Working…" : confirm}
          </button>
        </div>
      </div>
    </OpsDialog>
  );
}

function PaidDialog({
  summary,
  busy,
  onClose,
  onPaid,
}: {
  summary: OpsInvoiceSummary;
  busy: boolean;
  onClose: () => void;
  onPaid: (reference: string) => void;
}) {
  const refId = useId();
  const [reference, setReference] = useState("");
  const [tried, setTried] = useState(false);
  const missing = reference.trim() === "";

  function submit(event: FormEvent) {
    event.preventDefault();
    setTried(true);
    if (!missing) onPaid(reference.trim());
  }

  return (
    <OpsDialog title={`Mark ${summary.number ?? "the invoice"} paid`} crumb={summary.clinic_name} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4 p-6" noValidate>
        <p className="text-sm text-slate-900">
          {formatPaise(summary.total_paise)} for {summary.month}. The owner sees the reference on the invoice; the audit log does not keep it.
        </p>
        <div>
          <label htmlFor={refId} className="mb-1 block text-sm font-semibold text-slate-900">
            UPI reference <span className="text-brand-700">*</span>
          </label>
          <input
            id={refId}
            data-autofocus
            required
            maxLength={100}
            value={reference}
            onChange={(event) => setReference(event.target.value)}
            aria-invalid={tried && missing}
            className="w-full rounded-lg border border-slate-300 bg-surface px-3 py-2 text-sm text-slate-900 focus:border-brand-700 focus:outline-none"
          />
          {tried && missing && <p className="mt-1 text-xs font-semibold text-danger">Enter the UPI reference the clinic paid with.</p>}
        </div>
        <div className="flex items-center justify-end gap-2.5 pt-2">
          <button type="button" onClick={onClose} className="ops-invoice-secondary">
            Go back
          </button>
          <button type="submit" disabled={busy} className="ops-invoice-primary">
            {busy ? "Saving…" : "Mark paid"}
          </button>
        </div>
      </form>
    </OpsDialog>
  );
}

const REASON_MAX = 200;

/** Q-CN-2, Q-CN-3: the reason is printed on the credit note the owner receives. */
function CancelDialog({
  summary,
  busy,
  onClose,
  onCancel,
}: {
  summary: OpsInvoiceSummary;
  busy: boolean;
  onClose: () => void;
  onCancel: (reason: string) => void;
}) {
  const reasonId = useId();
  const hintId = useId();
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const missing = reason.trim() === "";

  function submit(event: FormEvent) {
    event.preventDefault();
    setTried(true);
    if (!missing) onCancel(reason.trim());
  }

  return (
    <OpsDialog title={`Cancel ${summary.number ?? "the invoice"} with a credit note`} crumb={summary.clinic_name} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4 p-6" noValidate>
        <p className="text-sm text-slate-900">
          A credit note cancels the whole invoice, {formatPaise(summary.total_paise)} for {summary.month}. It gets its own number and cannot be undone. The clinic&apos;s owners are
          told in the app and by email.
          {summary.status === "PAID" && " The invoice is paid: settle the amount with the clinic outside MediEase."}
        </p>
        <div>
          <label htmlFor={reasonId} className="mb-1 block text-sm font-semibold text-slate-900">
            Reason <span className="text-brand-700">*</span>
          </label>
          <textarea
            id={reasonId}
            data-autofocus
            required
            rows={3}
            maxLength={REASON_MAX}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            aria-invalid={tried && missing}
            aria-describedby={hintId}
            className="w-full rounded-lg border border-slate-300 bg-surface px-3 py-2 text-sm text-slate-900 focus:border-brand-700 focus:outline-none"
          />
          <p id={hintId} className="mt-1 text-xs text-slate-600">
            Printed on the credit note for the owner. Up to {REASON_MAX} characters.
          </p>
          {tried && missing && <p className="mt-1 text-xs font-semibold text-danger">Enter why the invoice is cancelled.</p>}
        </div>
        <div className="flex items-center justify-end gap-2.5 pt-2">
          <button type="button" onClick={onClose} className="ops-invoice-secondary">
            Go back
          </button>
          <button type="submit" disabled={busy} className="ops-invoice-primary">
            {busy ? "Cancelling…" : "Issue the credit note"}
          </button>
        </div>
      </form>
    </OpsDialog>
  );
}
