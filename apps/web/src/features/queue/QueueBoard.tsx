"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";

import { CalendarDays, CalendarPlus, ChevronLeft, ChevronRight, Clock, Stethoscope, TriangleAlert, UserPlus } from "lucide-react";

import { ConfirmDialog } from "@/components/ConfirmDialog";
import { Dialog } from "@/components/Dialog";
import { Button } from "@/components/ui/Button";
import { ListSkeleton } from "@/components/ui/Skeleton";
import { Spinner } from "@/components/ui/Spinner";
import { StatusMessage } from "@/components/ui/StatusMessage";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { EmptyState } from "@/components/ui/EmptyState";
import { LayoutMotion } from "@/components/ui/LayoutMotion";
import { TABLE, TH } from "@/components/ui/table";
import { useNow } from "@/components/useNow";
import { ErrorNotice } from "@/features/auth/ErrorNotice";
import { useSession } from "@/features/auth/SessionProvider";
import { BookDrawer, type BookingTarget } from "@/features/appointments/BookDrawer";
import { CancelDialog } from "@/features/appointments/CancelDialog";
import { AttachForm } from "@/features/attachments/AttachForm";
import { PatientPicker } from "@/features/appointments/PatientPicker";
import { STATUS_LABELS, placeText, useAppointmentApi, type AppointmentStatus, type Doctor } from "@/features/appointments/api";
import { clinicToday } from "@/features/patients/fields";
import { useRxApi } from "@/features/prescriptions/api";
import { usePrint } from "@/features/prescriptions/PrintAndLink";
import { visitPath } from "@/features/visits/paths";
import { BIL_VISIT_BILLED, billPath, useBillsApi } from "@/features/bills/api";
import { useClinic } from "@/features/shell/ClinicGate";
import { ApiError } from "@/lib/api/client";
import { addDays, formatClock, formatDay } from "@/lib/format/time";

import "./queue.css";
import { QueueRow, type QueueEntry } from "./QueueRow";
import { useQueue } from "./useQueue";

export const QUE_INVALID_TRANSITION = "QUE_INVALID_TRANSITION";
export const VIS_ALREADY_EXISTS = "VIS_ALREADY_EXISTS";
const STORAGE_PREFIX = "mediease.queue.doctor.";

/** D27: a doctor sees their own day; others the doctor last chosen here, else the first active. */
export function initialDoctor(doctors: readonly Doctor[], userId: string, remembered: string | null): string | undefined {
  const active = doctors.filter((d) => d.is_active);
  return active.find((d) => d.user_id === userId)?.id ?? active.find((d) => d.id === remembered)?.id ?? active[0]?.id;
}

type Overlay =
  | { readonly kind: "book"; readonly target: BookingTarget }
  | { readonly kind: "cancel"; readonly entry: QueueEntry }
  | { readonly kind: "no-show"; readonly entry: QueueEntry }
  | { readonly kind: "walk-in" }
  | { readonly kind: "attach"; readonly entry: QueueEntry };

/**
 * The live queue board (FR-QUE-01, FR-QUE-03, M3-P5): one doctor's day, refreshed every 5 s.
 * Every action sends the status the row showed (D18); when another screen moved first the row
 * refreshes and says so. Each action is reported in a status message naming the patient and the
 * time, so a slip is seen at once (the safeguard for single-click steps, D29).
 *
 * M10-P5a (issue #108), to mediease_front_desk_redesign.html: the title with the day and doctor,
 * *Add walk-in* and *Book*; the doctor (a picker when there are several) beside the day steps in
 * one bar; each session a card with its time, booking count and state, and its rows as before.
 * Styled in queue.css (plain CSS).
 */
export function QueueBoard({
  initialOverlay,
  initialDate,
  initialDoctorId,
}: {
  initialOverlay?: "book" | "walk-in";
  /** M10-P5a: Today's *View queue* opens that session's doctor (`/queue?doctor=<id>`). */
  initialDoctorId?: string;
  /** M6a-P7: a notification's link opens the queue on its day (`/queue?date=YYYY-MM-DD`). */
  initialDate?: string;
} = {}) {
  const clinic = useClinic();
  const { identity, clinic: choice, endSession } = useSession();
  const api = useAppointmentApi();
  const permissions = choice.kind === "active" ? choice.membership.permissions : [];
  const canMove = permissions.includes("QUEUE_MOVE");
  const canManage = permissions.includes("APPOINTMENTS_MANAGE");
  const canWriteClinical = permissions.includes("CLINICAL_WRITE");
  const canPrint = permissions.includes("RX_PRINT");
  const canBill = permissions.includes("BILLING_MANAGE");
  const canAttach = permissions.includes("ATTACHMENTS_ADD");
  const billsApi = useBillsApi();
  const router = useRouter();
  const rxApi = useRxApi();
  const printer = usePrint();
  const now = useNow();
  const today = clinicToday(clinic.timezone, new Date(now));
  const storageKey = `${STORAGE_PREFIX}${clinic.id}`;

  const [doctors, setDoctors] = useState<readonly Doctor[] | undefined>(undefined);
  const [doctorsError, setDoctorsError] = useState<unknown>(undefined);
  const [doctorsAttempt, setDoctorsAttempt] = useState(0);
  const [doctorId, setDoctorId] = useState<string | undefined>(undefined);
  const [date, setDate] = useState(initialDate ?? today);
  const [overlay, setOverlay] = useState<Overlay | undefined>(undefined);
  const [message, setMessage] = useState("");
  const [actionError, setActionError] = useState<unknown>(undefined);
  const [busy, setBusy] = useState(false);
  const pickerId = useId();
  const dateId = useId();

  // M6a-P6: Today's front-desk quick actions open the booking or walk-in drawer here, once.
  const asked = useRef(initialOverlay);

  useEffect(() => {
    let cancelled = false;
    api.doctors().then(
      (items) => {
        if (cancelled) return;
        setDoctors(items);
        const linked = items.find((d) => d.is_active && d.id === initialDoctorId)?.id;
        const chosen = linked ?? initialDoctor(items, identity.user.id, window.localStorage.getItem(storageKey));
        setDoctorId(chosen);
        if (chosen !== undefined && asked.current === "book" && canManage) {
          setOverlay({ kind: "book", target: { kind: "book" } });
        } else if (chosen !== undefined && asked.current === "walk-in" && canMove) {
          setOverlay({ kind: "walk-in" });
        }
        asked.current = undefined;
      },
      (error: unknown) => {
        if (!cancelled && !endSession(error)) setDoctorsError(error);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [api, identity.user.id, storageKey, endSession, canManage, canMove, doctorsAttempt, initialDoctorId]);

  const { queue, error, refresh } = useQueue({
    date,
    ...(doctorId === undefined ? {} : { doctorId }),
    ...(api.clinicId === undefined ? {} : { clinicId: api.clinicId }),
  });
  const clock = (iso: string) => formatClock(iso, clinic.timezone);
  const at = () => clock(new Date().toISOString());

  function chooseDoctor(id: string) {
    setDoctorId(id);
    window.localStorage.setItem(storageKey, id);
  }

  function done(text: string) {
    setOverlay(undefined);
    setActionError(undefined);
    setMessage(text);
    refresh();
  }

  // M4-P6: the rows of the signed-in doctor's own profile open the consultation screen.
  const myDoctorIds = new Set((doctors ?? []).filter((d) => d.user_id === identity.user.id).map((d) => d.id));
  const isMine = (entry: QueueEntry) => canWriteClinical && myDoctorIds.has(entry.doctor_id);

  /** Opens the entry's visit, starting it first when there is none yet (a second start reopens it). */
  async function open(entry: QueueEntry) {
    if (entry.visit_id !== null) {
      router.push(visitPath(entry.visit_id));
      return;
    }
    try {
      const visit = await rxApi.startVisit(entry.id);
      router.push(visitPath(visit.id));
    } catch (failure) {
      const existing = failure instanceof ApiError && failure.code === VIS_ALREADY_EXISTS ? failure.details["visit_id"] : undefined;
      if (typeof existing === "string") {
        router.push(visitPath(existing));
        return;
      }
      throw failure;
    }
  }

  /** M6d-P2: the visit's bill, drafted now or the one it already has. */
  async function billFromRow(entry: QueueEntry) {
    if (entry.visit_id === null) return;
    setBusy(true);
    setActionError(undefined);
    try {
      router.push(billPath((await billsApi.draft(entry.patient.id, entry.visit_id)).id));
    } catch (failure) {
      const existing = failure instanceof ApiError && failure.code === BIL_VISIT_BILLED ? failure.details["bill_id"] : undefined;
      if (typeof existing === "string") router.push(billPath(existing));
      else if (!endSession(failure)) setActionError(failure);
    } finally {
      setBusy(false);
    }
  }

  async function openFromRow(entry: QueueEntry) {
    setBusy(true);
    setActionError(undefined);
    try {
      await open(entry);
    } catch (failure) {
      if (!endSession(failure)) setActionError(failure);
    } finally {
      setBusy(false);
    }
  }

  async function step(entry: QueueEntry, to: AppointmentStatus) {
    const who = entry.patient.full_name;
    setBusy(true);
    setActionError(undefined);
    try {
      if (to === "COMPLETED" && isMine(entry) && entry.visit_id !== null) {
        // The doctor's own Complete closes the visit too, so its 24-hour lock starts (FR-VIS-05).
        await rxApi.completeVisit(entry.visit_id);
        done(`${who} marked completed at ${at()}.`);
        return;
      }
      await api.transition(entry.id, entry.status, to);
      if (to === "IN_CONSULTATION" && isMine(entry)) {
        // The doctor's own Start goes straight to the consultation (journey step 1).
        try {
          await open({ ...entry, status: to });
        } catch (failure) {
          refresh(); // the row has moved even though the visit could not be opened
          throw failure;
        }
        return;
      }
      done(`${who} marked ${STATUS_LABELS[to].toLowerCase()} at ${at()}.`);
    } catch (failure) {
      if (endSession(failure)) return;
      if (failure instanceof ApiError && failure.code === QUE_INVALID_TRANSITION) {
        const real = failure.details["from"];
        const now = typeof real === "string" && real in STATUS_LABELS ? STATUS_LABELS[real as AppointmentStatus] : "changed";
        setMessage(`Someone else already updated ${who}: now ${now.toLowerCase()}. The queue has been refreshed.`);
        refresh();
      } else {
        setActionError(failure);
      }
    } finally {
      setBusy(false);
      setOverlay(undefined);
    }
  }

  /** M6b-P6 (R69): the patient's live token link, copied to send by WhatsApp or SMS. */
  async function copyLiveLink(entry: QueueEntry) {
    const who = entry.patient.full_name;
    setActionError(undefined);
    try {
      const { url } = await api.liveLink(entry.id);
      try {
        await navigator.clipboard.writeText(url);
        setMessage(`Live link for ${who} copied. It works until the session ends.`);
      } catch {
        setMessage(`Live link for ${who}: ${url}`);
      }
    } catch (failure) {
      if (!endSession(failure)) setActionError(failure);
    }
  }

  const sessions = queue?.sessions ?? [];
  const isToday = date === today;

  const activeDoctors = (doctors ?? []).filter((d) => d.is_active);
  const doctorName = activeDoctors.find((d) => d.id === doctorId)?.display_name;

  return (
    <section aria-labelledby="queue-heading" className="space-y-4">
      {/* M7c-P7 (M4): the page's title and its two actions; Book is the one primary action. */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 id="queue-heading" className="heading-5 text-slate-900">
            {isToday ? "Today's queue" : `Queue for ${formatDay(date)}`}
          </h1>
          <p className="mt-1 text-slate-700">
            {formatDay(date)}
            {doctorName !== undefined ? ` · ${doctorName}` : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canMove && isToday && doctorId !== undefined && (
            <Button onClick={() => setOverlay({ kind: "walk-in" })} icon={<UserPlus className="size-4" />}>
              Add walk-in
            </Button>
          )}
          {canManage && doctorId !== undefined && (
            <Button variant="primary" onClick={() => setOverlay({ kind: "book", target: { kind: "book" } })} icon={<CalendarPlus className="size-4" />}>
              Book
            </Button>
          )}
        </div>
      </div>

      {/* Which doctor and which day: the board's filters, in one bar. */}
      <div className="queue-filters">
        {activeDoctors.length > 1 ? (
          <div className="queue-field">
            <label htmlFor={pickerId} className="queue-field-label">
              Doctor
            </label>
            <select id={pickerId} value={doctorId ?? ""} onChange={(event) => chooseDoctor(event.target.value)} className="queue-control">
              {activeDoctors.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.display_name}
                </option>
              ))}
            </select>
          </div>
        ) : (
          doctorName !== undefined && (
            <p className="queue-field">
              <span className="queue-field-label">Doctor</span>
              <span className="queue-doctor">{doctorName}</span>
            </p>
          )
        )}
        <nav aria-label="Day" className="queue-days">
          <button type="button" className="queue-step" onClick={() => setDate(addDays(date, -1))}>
            <ChevronLeft aria-hidden="true" className="size-4" />
            <span className="max-sm:sr-only">Previous day</span>
          </button>
          <label htmlFor={dateId} className="sr-only">
            Date
          </label>
          <input
            id={dateId}
            type="date"
            value={date}
            onChange={(event) => event.target.value !== "" && setDate(event.target.value)}
            className="queue-control queue-date"
          />
          <button type="button" className="queue-step" onClick={() => setDate(addDays(date, 1))}>
            <span className="max-sm:sr-only">Next day</span>
            <ChevronRight aria-hidden="true" className="size-4" />
          </button>
          {!isToday && (
            <button type="button" className="queue-step" onClick={() => setDate(today)}>
              Today
            </button>
          )}
        </nav>
      </div>

      {/* One live region for every outcome on the board; it says who and when (D29). */}
      <StatusMessage message={message} />
      {actionError !== undefined && <ErrorNotice error={actionError} />}
      {printer.error !== undefined && <ErrorNotice error={printer.error} />}
      {printer.printing && (
        <p role="status" className="inline-flex items-center gap-2 text-slate-700">
          <Spinner /> Preparing the prescription…
        </p>
      )}
      {doctorsError !== undefined && <ErrorNotice error={doctorsError} onRetry={() => {
            setDoctorsError(undefined);
            setDoctorsAttempt((n) => n + 1);
          }} />}
      {error !== undefined && (
        <ErrorNotice
          error={error}
          onRetry={refresh}
          {...(queue === undefined ? {} : { message: "The queue could not be refreshed; it will try again." })}
        />
      )}

      {doctors !== undefined && doctorId === undefined && (
        <EmptyState icon={<Stethoscope className="size-5" />} title="No active doctors yet">
          Ask the clinic owner to add one.
        </EmptyState>
      )}
      {((doctors === undefined && doctorsError === undefined) || (doctorId !== undefined && queue === undefined && error === undefined)) && (
        <ListSkeleton label="Loading the queue…" />
      )}
      {queue !== undefined && sessions.length === 0 && (
        <EmptyState icon={<CalendarDays className="size-5" />} title={`No sessions for this doctor on ${formatDay(date)}.`}>
          Sessions come from the doctor&apos;s weekly schedule.
        </EmptyState>
      )}
      {sessions.length > 0 && (
      <div className="queue-sessions">
      {sessions.map((session) => {
        const sessionDay = session.on_date === today || (now >= new Date(session.starts_at).getTime() && now < new Date(session.ends_at).getTime());
        const rows = session.appointments;
        return (
          <section
            key={session.id}
            aria-label={`Session ${clock(session.starts_at)} to ${clock(session.ends_at)}`}
            className="queue-session"
          >
            <div className="queue-session-head">
              <div className="min-w-0">
                <h2 className="queue-session-time">
                  <Clock aria-hidden="true" className="size-4 text-slate-500" />
                  {clock(session.starts_at)}–{clock(session.ends_at)}
                </h2>
                <p className="queue-session-meta">
                  {session.mode === "TOKENS" ? "Tokens" : `${session.slot_minutes ?? ""}-minute slots`} · {session.booked_count} of {session.capacity} booked
                  {session.status === "CLOSED" && " · closed to new bookings"}
                </p>
              </div>
              <StatusBadge tone={session.status === "OPEN" ? "brand" : "neutral"}>{session.status === "OPEN" ? "Open" : "Closed"}</StatusBadge>
            </div>
            {session.status === "CLOSED" && rows.some((r) => r.status === "BOOKED" || r.status === "ARRIVED") && (
              // M6a-P8 (FR-APT-09): leave or a schedule change closed it with people still booked.
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-warning-line bg-warning-soft px-4 py-2.5 text-slate-900">
                <TriangleAlert aria-hidden="true" className="size-4 shrink-0 text-warning" />
                This session was closed by leave or a schedule change.{" "}
                <Link href="/bookings-to-move" className="font-semibold text-slate-900 underline underline-offset-4">
                  Move these bookings
                </Link>
              </p>
            )}
            {rows.length === 0 ? (
              <p className="queue-nobody">Nobody booked yet.</p>
            ) : (
              <LayoutMotion>
                <div className="p-3 md:p-0">
                  <table role="table" className={TABLE}>
                    <caption className="sr-only">Appointments in this session</caption>
                    <thead role="rowgroup">
                      <tr role="row">
                        <th role="columnheader" scope="col" className={TH}>
                          Place
                        </th>
                        <th role="columnheader" scope="col" className={TH}>
                          Patient
                        </th>
                        <th role="columnheader" scope="col" className={TH}>
                          Status
                        </th>
                        <th role="columnheader" scope="col" className={TH}>
                          Waiting
                        </th>
                        <th role="columnheader" scope="col" className={`${TH} text-right`}>
                          Actions
                        </th>
                      </tr>
                    </thead>
                    <tbody role="rowgroup">
                      {rows.map((entry) => (
                        <QueueRow
                          key={entry.id}
                          entry={entry}
                          session={session}
                          actions={{
                            canMove: canMove && sessionDay,
                            canManage,
                            busy,
                            onStep: (e, to) => void step(e, to),
                            onNoShow: (e) => setOverlay({ kind: "no-show", entry: e }),
                            onCancel: (e) => setOverlay({ kind: "cancel", entry: e }),
                            onReschedule: (e) =>
                              setOverlay({
                                kind: "book",
                                target: { kind: "reschedule", appointment: e, patientName: e.patient.full_name },
                              }),
                            isMine,
                            onOpen: (e) => void openFromRow(e),
                            canPrint,
                            onPrint: printer.print,
                            ...(canBill ? { onBill: (e: QueueEntry) => void billFromRow(e) } : {}),
                            ...(canAttach ? { onAttach: (e: QueueEntry) => setOverlay({ kind: "attach", entry: e }) } : {}),
                            ...(canManage && isToday ? { onCopyLiveLink: (e: QueueEntry) => void copyLiveLink(e) } : {}),
                          }}
                        />
                      ))}
                    </tbody>
                  </table>
                </div>
              </LayoutMotion>
            )}
          </section>
        );
      })}
      </div>
      )}

      {overlay?.kind === "book" && doctors !== undefined && doctorId !== undefined && (
        <BookDrawer
          target={overlay.target}
          doctors={doctors.filter((d) => d.is_active)}
          doctorId={doctorId}
          date={date < today ? today : date}
          onDone={(_a, text) => done(text)}
          onClose={() => setOverlay(undefined)}
        />
      )}
      {overlay?.kind === "attach" && overlay.entry.visit_id !== null && (
        <Dialog title={`Attach a report for ${overlay.entry.patient.full_name}`} onClose={() => setOverlay(undefined)}>
          <AttachForm
            visitId={overlay.entry.visit_id}
            onAdded={(added) => {
              setMessage(`Report ${added.filename} attached for ${overlay.entry.patient.full_name} at ${at()}.`);
              setOverlay(undefined);
            }}
          />
          <div className="flex justify-end">
            <Button onClick={() => setOverlay(undefined)}>Close</Button>
          </div>
        </Dialog>
      )}
      {overlay?.kind === "cancel" && (
        <CancelDialog
          appointmentId={overlay.entry.id}
          patientName={overlay.entry.patient.full_name}
          onDone={(_a, text) => done(text)}
          onClose={() => setOverlay(undefined)}
        />
      )}
      {overlay?.kind === "no-show" && (
        <ConfirmDialog
          title={`Mark ${overlay.entry.patient.full_name} as a no-show?`}
          confirmLabel="Mark no-show"
          cancelLabel="Go back"
          danger
          busy={busy}
          onConfirm={() => void step(overlay.entry, "NO_SHOW")}
          onClose={() => setOverlay(undefined)}
        >
          {placeText(overlay.entry, clock)} · booked for {clock(overlay.entry.slot_start ?? overlay.entry.session_starts_at)}. If they arrive later today you
          can still mark them arrived.
        </ConfirmDialog>
      )}      {overlay?.kind === "walk-in" && doctorId !== undefined && <WalkInDialog doctorId={doctorId} onDone={done} onClose={() => setOverlay(undefined)} />}
    </section>
  );
}

/** D30: today's walk-in in one pick; the API chooses the session and place (D21). */
function WalkInDialog({ doctorId, onDone, onClose }: { doctorId: string; onDone: (text: string) => void; onClose: () => void }) {
  const clinic = useClinic();
  const api = useAppointmentApi();
  const { endSession } = useSession();
  const [error, setError] = useState<unknown>(undefined);
  const [saving, setSaving] = useState(false);

  return (
    <Dialog title="Add walk-in" onClose={onClose}>
      <PatientPicker
        onPick={(patient) => {
          if (saving) return;
          setSaving(true);
          setError(undefined);
          api.walkIn(doctorId, patient.id).then(
            (a) => onDone(`${patient.full_name} added as a walk-in: ${placeText(a, (iso) => formatClock(iso, clinic.timezone)).toLowerCase()}, arrived.`),
            (failure: unknown) => {
              setSaving(false);
              if (!endSession(failure)) setError(failure);
            },
          );
        }}
      />
      {saving && error === undefined && (
        <p role="status" className="inline-flex items-center gap-2 text-slate-700">
          <Spinner /> Adding…
        </p>
      )}
      {error !== undefined && <ErrorNotice error={error} />}
      <div className="flex justify-end">
        <Button onClick={onClose}>Close</Button>
      </div>
    </Dialog>
  );
}
