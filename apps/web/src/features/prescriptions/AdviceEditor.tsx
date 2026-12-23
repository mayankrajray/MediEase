"use client";

import { useId } from "react";

import { CalendarClock } from "lucide-react";

import { INPUT, INPUT_BASE, LABEL } from "@/components/ui/Field";
import { addDays, formatDay } from "@/lib/format/time";

import type { AdviceText } from "./draft";

const BOXES: readonly { readonly key: keyof AdviceText; readonly label: string; readonly rows: number }[] = [
  { key: "diet", label: "Diet", rows: 2 },
  { key: "activity", label: "Activity", rows: 2 },
  { key: "return_if", label: "Come back immediately if", rows: 2 },
  { key: "notes", label: "Other advice", rows: 2 },
];
const SHORTCUTS = [3, 7, 14] as const;
/** The follow-up shortcuts as compact chips beside the date (40 px, the clinic size). */
const CHIP =
  "inline-flex min-h-10 items-center justify-center rounded-full border border-line bg-surface px-3 text-sm font-semibold text-slate-800 transition-colors duration-200 ease-brand hover:border-brand-300 hover:bg-brand-50 hover:text-brand-900 disabled:cursor-not-allowed disabled:text-slate-500 motion-reduce:transition-none";

/**
 * Prescription-level advice and the follow-up (FR-RX-03): diet, activity and "come back
 * immediately if…", one entry per line, and notes, all shown to the patient as written; the
 * follow-up date with +3, +7 and +14 day shortcuts from the clinic's today.
 */
export function AdviceEditor({
  advice,
  followUp,
  today,
  disabled,
  onAdvice,
  onFollowUp,
  onLeave,
}: Readonly<{
  advice: AdviceText;
  followUp: string;
  today: string;
  disabled: boolean;
  onAdvice: (advice: AdviceText) => void;
  onFollowUp: (date: string) => void;
  /** Leaving a field saves at once (decision 2A). */
  onLeave: () => void;
}>) {
  const base = useId();
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        {BOXES.map((box) => (
          <div key={box.key}>
            <label htmlFor={`${base}-${box.key}`} className={LABEL}>
              {box.label}
              {box.key !== "notes" && <span className="text-sm font-normal text-slate-700"> (one per line)</span>}
            </label>
            <textarea
              id={`${base}-${box.key}`}
              rows={box.rows}
              disabled={disabled}
              maxLength={box.key === "notes" ? 2000 : 3000}
              value={advice[box.key]}
              onChange={(e) => onAdvice({ ...advice, [box.key]: e.target.value })}
              onBlur={onLeave}
              className={`${INPUT} mt-1`}
            />
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <div>
          <label htmlFor={`${base}-follow-up`} className={LABEL}>
            Follow-up
          </label>
          <input
            id={`${base}-follow-up`}
            type="date"
            min={addDays(today, 1)}
            max={addDays(today, 365)}
            disabled={disabled}
            value={followUp}
            onChange={(e) => onFollowUp(e.target.value)}
            onBlur={onLeave}
            className={`${INPUT_BASE} mt-1`}
          />
        </div>
        {SHORTCUTS.map((days) => (
          <button
            key={days}
            type="button"
            disabled={disabled}
            aria-label={`Follow-up in ${days} days`}
            onClick={() => onFollowUp(addDays(today, days))}
            className={CHIP}
          >
            +{days} d
          </button>
        ))}
        {followUp !== "" && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => onFollowUp("")}
            className={CHIP}
          >
            No follow-up
          </button>
        )}
        {followUp !== "" && (
          <p className="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-brand-50 px-3 text-sm font-semibold text-brand-900">
            <CalendarClock aria-hidden="true" className="size-4" />
            {formatDay(followUp)}
          </p>
        )}
      </div>
    </div>
  );
}
