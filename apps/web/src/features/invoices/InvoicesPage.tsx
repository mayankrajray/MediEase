"use client";

import { Download, ReceiptText } from "lucide-react";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHeader } from "@/components/ui/PageHeader";
import { ErrorNotice } from "@/features/auth/ErrorNotice";
import { useSession } from "@/features/auth/SessionProvider";
import { useClinic } from "@/features/shell/ClinicGate";
import { formatPaise } from "@/lib/format/money";

import { formatDate, openPdf, useInvoiceApi, type Invoice, type InvoiceList } from "./api";

import "./invoices.css";

/**
 * *Invoices* (M8-P6; FR-BIL-WA-02; Q5, Q-P6-1, Q-P6-2, Q-P6-4): MediEase's monthly invoices to
 * the clinic, issued and paid ones only, newest month first. Each card shows its lines, the total
 * and "Prices include GST" (no tax line: MediEase has no GSTIN yet), and opens its PDF. *How to
 * pay* gives MediEase's UPI ID; a paid invoice shows the UPI reference it was paid with.
 */
export function InvoicesPage() {
  const api = useInvoiceApi();
  const clinic = useClinic();
  const { endSession } = useSession();
  const [list, setList] = useState<InvoiceList | undefined>(undefined);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    let cancelled = false;
    api.list().then(
      (l) => {
        if (!cancelled) setList(l);
      },
      (failure: unknown) => {
        if (!cancelled && !endSession(failure)) setError(failure);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [api, endSession]);

  function download(invoice: Invoice) {
    setError(null);
    openPdf(api.pdf(invoice.id), `invoice-${(invoice.number ?? invoice.period).replaceAll("/", "-")}.pdf`, (failure) => {
      if (!endSession(failure)) setError(failure);
    });
  }

  return (
    <section className="space-y-4">
      <PageHeader title="Invoices" description="MediEase's monthly invoices to your clinic: your plan and your messages." />
      {error !== null && <ErrorNotice error={error} />}
      {list === undefined && error === null && <p role="status">Loading the invoices…</p>}
      {list !== undefined && (
        <>
          {list.payment.upi_id !== null && (
            <div className="invoice-pay" role="note" aria-label="How to pay">
              <p className="invoice-pay-title">How to pay</p>
              <p>
                Pay each invoice by UPI to <strong className="invoice-upi">{list.payment.upi_id}</strong> ({list.payment.seller_name}) and keep the reference. MediEase marks the invoice paid when the payment arrives.
              </p>
            </div>
          )}
          {list.items.length === 0 ? (
            <EmptyState title="No invoices yet." icon={<ReceiptText className="size-5" />}>
              MediEase sends the first after your trial ends.
            </EmptyState>
          ) : (
            <ul className="invoice-list" aria-label="Invoices">
              {list.items.map((invoice) => (
                <li key={invoice.id} className="invoice-card">
                  <div className="invoice-head">
                    <div>
                      <h2 className="invoice-month">{invoice.month}</h2>
                      <p className="invoice-number">{invoice.number}</p>
                    </div>
                    <p className="invoice-state" data-paid={invoice.status === "PAID" ? "" : undefined}>
                      {invoice.status === "PAID" && invoice.paid_at !== null
                        ? `Paid on ${formatDate(invoice.paid_at, clinic.timezone)}`
                        : `Issued ${invoice.issued_at === null ? "" : formatDate(invoice.issued_at, clinic.timezone)}`}
                    </p>
                  </div>
                  <table className="invoice-lines">
                    <caption className="sr-only">{`Invoice ${invoice.number ?? ""} for ${invoice.month}`}</caption>
                    <thead>
                      <tr>
                        <th scope="col">Item</th>
                        <th scope="col" className="invoice-num">
                          Quantity
                        </th>
                        <th scope="col" className="invoice-num">
                          Amount
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {invoice.lines.map((line) => (
                        <tr key={line.position}>
                          <td>{line.description}</td>
                          <td className="invoice-num">{line.quantity}</td>
                          <td className="invoice-num">{formatPaise(line.amount_paise)}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr>
                        <th scope="row" colSpan={2}>
                          Total
                        </th>
                        <td className="invoice-num invoice-total">{formatPaise(invoice.total_paise)}</td>
                      </tr>
                    </tfoot>
                  </table>
                  <div className="invoice-foot">
                    <p className="invoice-gst">
                      Prices include GST.
                      {invoice.paid_reference !== null && ` Paid with UPI ref ${invoice.paid_reference}.`}
                    </p>
                    <Button onClick={() => download(invoice)} icon={<Download className="size-4" />}>
                      Download PDF{" "}<span className="sr-only">for {invoice.month}</span>
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
