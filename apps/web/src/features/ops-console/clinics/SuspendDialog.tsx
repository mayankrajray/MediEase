"use client";

import { useId, useState, type FormEvent } from "react";

import { ErrorNotice } from "@/features/auth/ErrorNotice";
import { useSession } from "@/features/auth/SessionProvider";
import type { components } from "@/lib/api/schema";
import { sessionPost } from "@/lib/auth/refresh";

import type { OpsClinic } from "../OpsData";
import { OpsDialog } from "../ui";

type SuspendReason = components["schemas"]["SuspendReason"];

// M6c-P4 (R56): the reasons, worded as the existing ops screen words them.
const REASONS: readonly (readonly [SuspendReason, string])[] = [
  ["VERIFICATION_PROBLEM", "A verification problem"],
  ["CLINIC_REQUEST", "The clinic asked"],
  ["TERMS_BREACH", "A breach of the terms"],
  ["PAYMENT", "Payment"],
  ["OTHER", "Other (write a note)"],
];

/**
 * M10-P2c (issue #102): *Suspend <clinic>* as the mockup's dialog: what suspending does, the
 * reason (kept in the audit log), a note for MediEase (required for Other), *Go back* and
 * *Suspend the clinic*. `POST /ops/clinics/{id}/suspend` (M6c-P4), OPS_ADMIN, audited.
 */
export function SuspendDialog({ clinic, onClose, onDone }: { clinic: OpsClinic; onClose: () => void; onDone: () => void }) {
  const { endSession } = useSession();
  const reasonId = useId();
  const noteId = useId();
  const [reason, setReason] = useState<SuspendReason | "">("");
  const [note, setNote] = useState("");
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const needsNote = reason === "OTHER" && note.trim() === "";

  async function submit(event: FormEvent) {
    event.preventDefault();
    setTried(true);
    if (reason === "" || needsNote) return;
    setBusy(true);
    setError(null);
    try {
      await sessionPost(
        "/api/v1/ops/clinics/{clinic_id}/suspend",
        { reason, note: note.trim() === "" ? null : note.trim() },
        { pathParams: { clinic_id: clinic.id } },
      );
      onDone();
    } catch (failure) {
      if (!endSession(failure)) setError(failure);
    } finally {
      setBusy(false);
    }
  }

  return (
    <OpsDialog title={`Suspend ${clinic.name}`} onClose={onClose}>
      <form onSubmit={(event) => void submit(event)} className="space-y-4 p-6" noValidate>
        <div className="rounded-lg border border-line bg-surface-muted p-3.5 text-xs leading-relaxed text-slate-900">
          The clinic&apos;s page and booking stop at once, its staff cannot sign in to it, and every open booking request is
          withdrawn; each patient is told in the app that the clinic cannot take their request.
        </div>
        <div>
          <label htmlFor={reasonId} className="mb-1 block text-sm font-semibold text-slate-900">
            Reason (kept in the audit log) <span className="text-brand-700">*</span>
          </label>
          <select
            id={reasonId}
            data-autofocus
            required
            value={reason}
            onChange={(event) => setReason(event.target.value as SuspendReason | "")}
            aria-invalid={tried && reason === ""}
            className="w-full rounded-lg border border-slate-300 bg-surface px-3 py-2 text-sm text-slate-900 focus:border-brand-700 focus:outline-none"
          >
            <option value="">Choose a reason</option>
            {REASONS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
          {tried && reason === "" && <p className="mt-1 text-xs font-semibold text-danger">Choose a reason.</p>}
        </div>
        <div>
          <label htmlFor={noteId} className="mb-1 block text-sm font-semibold text-slate-900">
            Note for MediEase
          </label>
          <textarea
            id={noteId}
            rows={3}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder="Not shown to the clinic or its patients. Required for Other."
            aria-invalid={tried && needsNote}
            className="w-full rounded-lg border border-slate-300 bg-surface px-3 py-2 text-sm text-slate-900 focus:border-brand-700 focus:outline-none"
          />
          {tried && needsNote && <p className="mt-1 text-xs font-semibold text-danger">Please write a note when choosing Other.</p>}
        </div>
        {error !== null && <ErrorNotice error={error} />}
        <div className="flex items-center justify-end gap-2.5 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 bg-surface px-4 py-2 text-sm font-semibold text-slate-900 transition-colors hover:bg-surface-muted"
          >
            Go back
          </button>
          <button
            type="submit"
            disabled={busy}
            className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-surface transition-colors hover:bg-slate-900/90 disabled:cursor-not-allowed"
          >
            {busy ? "Suspending…" : "Suspend the clinic"}
          </button>
        </div>
      </form>
    </OpsDialog>
  );
}
