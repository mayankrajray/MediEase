"use client";

import { History, RotateCcw } from "lucide-react";
import Link from "next/link";

import { Button } from "@/components/ui/Button";
import type { VisitSummary } from "@/features/prescriptions/api";
import { lineSummary } from "@/features/prescriptions/vocabulary";
import { formatDateTime } from "@/lib/format/time";

import { CARD, CARD_TITLE } from "./card";
import { visitPath } from "./paths";

/**
 * The patient's earlier visits (FR-VIS-03, spec §6), newest first: the complaint, the diagnosis
 * and the medicines issued. "Repeat" copies a visit's medicines into the prescription being
 * written; the doctor then edits them like any other line. M7c-P7 (M8): a timeline, one dot per
 * visit, the medicines as a quiet list and *Repeat* as a small button. M10-P5b (issue #110): each
 * visit is a quiet card instead, as mediease_doctor_redesign.html draws them (consultation.css).
 */
export function HistoryTimeline({
  history,
  timeZone,
  onRepeat,
}: Readonly<{ history: readonly VisitSummary[]; timeZone: string; onRepeat?: ((visit: VisitSummary) => void) | undefined }>) {
  return (
    <section aria-labelledby="history-heading" className={CARD}>
      <h2 id="history-heading" className={CARD_TITLE}>
        <History aria-hidden="true" className="size-5 text-brand-700" />
        Earlier visits
      </h2>
      {history.length === 0 && <p className="text-slate-700">This is the first visit.</p>}
      {history.length > 0 && (
        <ol className="consult-visits">
          {history.map((v) => {
            const when = formatDateTime(v.started_at, timeZone);
            return (
              <li key={v.id} className="consult-visit">
                <Link href={visitPath(v.id)} className="consult-visit-when">
                  {when}
                </Link>
                {v.chief_complaint !== null && <p className="consult-visit-text">Complaint: {v.chief_complaint}</p>}
                {v.diagnosis !== null && <p className="consult-visit-text">Diagnosis: {v.diagnosis}</p>}
                {v.prescription !== null && v.prescription.items.length > 0 && (
                  <>
                    <ul className="consult-visit-meds">
                      {v.prescription.items.map((item, i) => (
                        <li key={i}>{lineSummary(item)}</li>
                      ))}
                    </ul>
                    {onRepeat !== undefined && (
                      <Button size="sm" aria-label={`Repeat the medicines of ${when}`} onClick={() => onRepeat(v)} icon={<RotateCcw className="size-3.5" />}>
                        Repeat
                      </Button>
                    )}
                  </>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
