"use client";

import { useId, useMemo, useState, type FormEvent } from "react";

import { ErrorNotice } from "@/features/auth/ErrorNotice";
import { useSession } from "@/features/auth/SessionProvider";
import { ApiError } from "@/lib/api/client";
import { sessionPut } from "@/lib/auth/refresh";

import { OpsDialog } from "../ui";

const FIRST = "Asia/Kolkata";

/** Q-T4: every IANA zone the browser knows, Asia/Kolkata first; the server checks the name. */
export function zoneOptions(current: string): readonly string[] {
  const all = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [FIRST];
  const rest = [...new Set([...all, current])].filter((z) => z !== FIRST).sort();
  return [FIRST, ...rest];
}

/**
 * Issue #133 (Q-T1..4): MediEase changes a clinic's timezone. Refused while the clinic has
 * bookings today or later (the server says how many); otherwise its future sessions move to the
 * new zone's times. Reminders already queued and this month's invoice keep theirs.
 */
export function TimezoneDialog({
  clinicId,
  clinicName,
  current,
  onClose,
  onChanged,
}: {
  clinicId: string;
  clinicName: string;
  current: string;
  onClose: () => void;
  onChanged: (timezone: string) => void;
}) {
  const { endSession } = useSession();
  const selectId = useId();
  const zones = useMemo(() => zoneOptions(current), [current]);
  const [zone, setZone] = useState(current);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const [problem, setProblem] = useState<unknown>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || zone === current) return;
    setBusy(true);
    setSaid(null);
    setProblem(null);
    try {
      const { data } = await sessionPut("/api/v1/ops/clinics/{clinic_id}/timezone", { timezone: zone }, { pathParams: { clinic_id: clinicId } });
      onChanged(data.timezone);
    } catch (failure) {
      if (failure instanceof ApiError && failure.code === "CLN_CLINIC_HAS_BOOKINGS") setSaid(failure.message);
      else if (!endSession(failure)) setProblem(failure);
    } finally {
      setBusy(false);
    }
  }

  return (
    <OpsDialog title="Change the timezone" crumb={clinicName} onClose={onClose}>
      <form onSubmit={(event) => void submit(event)} className="space-y-4 p-6" noValidate>
        <p className="text-sm text-slate-900">
          The clinic&apos;s future sessions move to the new zone&apos;s times, with the same hours on the clock. This is refused while the clinic has bookings today or later.
          Reminders already queued and this month&apos;s invoice keep the times they were set with. The owner sees the change in their audit log.
        </p>
        <div>
          <label htmlFor={selectId} className="mb-1 block text-sm font-semibold text-slate-900">
            Timezone
          </label>
          <select
            id={selectId}
            data-autofocus
            value={zone}
            onChange={(event) => {
              setZone(event.target.value);
              setSaid(null);
            }}
            className="ops-invoice-select w-full"
          >
            {zones.map((z) => (
              <option key={z} value={z}>
                {z === current ? `${z} (now)` : z}
              </option>
            ))}
          </select>
        </div>
        {said !== null && (
          <p role="alert" className="ops-invoice-warning">
            {said}
          </p>
        )}
        {problem !== null && <ErrorNotice error={problem} />}
        <div className="flex items-center justify-end gap-2.5 pt-2">
          <button type="button" onClick={onClose} className="ops-invoice-secondary">
            Go back
          </button>
          <button type="submit" disabled={busy || zone === current} className="ops-invoice-primary">
            {busy ? "Changing…" : "Change the timezone"}
          </button>
        </div>
      </form>
    </OpsDialog>
  );
}
