"use client";

import { CircleCheck } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { EmptyState } from "@/components/ui/EmptyState";
import { ListSkeleton } from "@/components/ui/Skeleton";
import { TABLE, TABLE_WRAP, TD, TH, TR } from "@/components/ui/table";
import { ErrorNotice } from "@/features/auth/ErrorNotice";
import { useSession } from "@/features/auth/SessionProvider";
import { patientPath } from "@/features/patients/RegisterPatientDrawer";
import { formatPaise } from "@/lib/format/money";
import { formatDay } from "@/lib/format/time";

import { useBillsApi, type DuesList } from "./api";
import "./billing.css";

/**
 * *Dues* (M6d-P3; FR-BIL-05; billing R39): every patient who owes on an issued bill, the largest
 * first, for owners and the front desk (COLLECTION_VIEW).
 *
 * M10-P5a (issue #108), to mediease_front_desk_redesign.html: the title and the total on one card
 * with how many patients across how many bills, then the table in a card (billing.css).
 */
/** How many bills the patients owe on, across the list. */
function billCount(dues: DuesList): number {
  return dues.items.reduce((sum, d) => sum + d.bills, 0);
}

export function DuesPage() {
  const api = useBillsApi();
  const { endSession } = useSession();
  const [dues, setDues] = useState<DuesList | undefined>(undefined);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    let cancelled = false;
    api.dues().then(
      (list) => {
        if (!cancelled) setDues(list);
      },
      (failure: unknown) => {
        if (!cancelled && !endSession(failure)) setError(failure);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [api, endSession]);

  return (
    <section className="space-y-4">
      <div className="billing-head">
        <div className="min-w-0">
          <h1 className="heading-5 text-slate-900">Dues</h1>
          {dues !== undefined && <p className="mt-1 text-slate-700">{`In all: ${formatPaise(dues.total_paise)}`}</p>}
        </div>
        {dues !== undefined && dues.items.length > 0 && (
          <span className="billing-pill">
            {dues.items.length} {dues.items.length === 1 ? "patient" : "patients"} · {billCount(dues)} {billCount(dues) === 1 ? "bill" : "bills"}
          </span>
        )}
      </div>
      {error !== null && <ErrorNotice error={error} />}
      {dues === undefined && error === null && <ListSkeleton label="Loading dues…" />}
      {dues !== undefined && dues.items.length === 0 && <EmptyState title="Nobody owes the clinic anything." icon={<CircleCheck className="size-5" />} />}
      {dues !== undefined && dues.items.length > 0 && (
        <div className={`billing-card ${TABLE_WRAP}`}>
          <table className={TABLE} role="table">
            <caption className="sr-only">Patients who owe the clinic</caption>
            <thead role="rowgroup">
              <tr role="row">
                {["Patient", "Bills", "Owes", "Oldest bill"].map((h) => (
                  <th key={h} role="columnheader" scope="col" className={TH}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody role="rowgroup">
              {dues.items.map((d) => (
                <tr key={d.patient?.id ?? d.oldest_bill_date} role="row" className={TR}>
                  <td role="cell" data-label="Patient" className={TD}>
                    {d.patient === null ? (
                      "–"
                    ) : (
                      <Link href={patientPath(d.patient.id)} className="billing-patient">
                        {d.patient.full_name} · {d.patient.code}
                      </Link>
                    )}
                  </td>
                  <td role="cell" data-label="Bills" className={`${TD} tabular-nums text-slate-900`}>
                    {d.bills}
                  </td>
                  <td role="cell" data-label="Owes" className={`${TD} font-semibold tabular-nums text-warning`}>
                    {formatPaise(d.due_paise)}
                  </td>
                  <td role="cell" data-label="Oldest bill" className={`${TD} text-slate-600`}>
                    {formatDay(d.oldest_bill_date)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
