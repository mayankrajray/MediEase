"use client";

import {
  ArrowRight,
  CalendarClock,
  CalendarDays,
  CalendarPlus,
  ChevronRight,
  Clock,
  Footprints,
  ListOrdered,
  type LucideIcon,
  UserPlus,
  Users,
  Wallet,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState, type ReactNode } from "react";

import { Avatar } from "@/components/ui/Avatar";
import { buttonClasses } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { cx } from "@/components/ui/cx";
import { EmptyState } from "@/components/ui/EmptyState";
import { m } from "@/components/ui/Motion";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import { StatTile } from "@/components/ui/StatTile";
import { StatusBadge, TONES, type Tone } from "@/components/ui/StatusBadge";
import { Tabs } from "@/components/ui/Tabs";
import { ErrorNotice } from "@/features/auth/ErrorNotice";
import { useSession } from "@/features/auth/SessionProvider";
import { useRegisterPatient } from "@/features/patients/RegisterPatientProvider";
import { useClinic } from "@/features/shell/ClinicGate";
import { AppPromptsGate } from "@/features/pwa/AppPromptsGate";
import type { Permission } from "@/features/shell/nav";
import { QUICK_ACTIONS, type Workspace } from "@/features/shell/workspace";
import { useWorkspace } from "@/features/shell/WorkspaceProvider";
import { useTeamApi } from "@/features/team/api";
import { sessionGet } from "@/lib/auth/refresh";
import { formatPaise } from "@/lib/format/money";
import { formatDateTime, formatDay } from "@/lib/format/time";

import {
  NEXT_STATUS,
  SESSION_STATUS,
  noShowRate,
  placeLabel,
  sessionHours,
  type Day,
  type TodaySession,
} from "./labels";
import "./today.css";
import { useToday, type Today } from "./useToday";

/**
 * Today (M6-P1, decisions 5A and 6A): the first screen of every clinic role. Front desk and
 * owners see the clinic; a doctor sees their own sessions. Each count links to the screen it
 * summarises. The numbers refresh with the queue's 5-second rhythm. Owners and doctors also get
 * the last 7 days in a second tab. Counts, codes and first names only: nothing clinical.
 *
 * M7c-P7 (M3): the quick actions sit in the page header (the primary action top right); the five
 * counts are one strip instead of five cards; the day's work (next up, sessions) takes the wide
 * column and what needs following up the narrow one, as list rows instead of cards inside cards.
 * No entrance choreography: only a changed number moves. Each section loads and fails on its own.
 *
 * M10-P5a (issue #108), to mediease_front_desk_redesign.html for every role: the quick actions as
 * three cards under the title, the five counts as cards, *Next up* and the sessions (each with
 * *View queue*) in the wide column; follow-ups and messages, the pending dues (front desk and
 * owners) and the install card in the narrow one. Styled in today.css (plain CSS).
 *
 * M10-P5b (issue #110), to mediease_doctor_redesign.html: the *Today | Last 7 days* switch sits
 * beside the title; the doctor's quick actions carry their figures (sessions and bookings, patients
 * seen, follow-ups overdue); a doctor's follow-ups are one row; *Last consultation* names their
 * latest completed visit (first name, code, when, whether it is locked) with *Open*.
 */
export function TodayDashboard() {
  const clinic = useClinic();
  const { clinic: choice, endSession } = useSession();
  const clinicId =
    choice.kind === "active" && choice.sendClinicHeader
      ? choice.membership.clinic_id
      : undefined;
  const role = choice.kind === "active" ? choice.membership.role : "FRONT_DESK";
  const permissions: readonly Permission[] =
    choice.kind === "active" ? choice.membership.permissions : [];
  const view = useWorkspace();
  const workspace = view?.workspace ?? role;
  // M6a-P6 (decision 4A): only a practising owner asks for the Doctor view; a doctor gets it anyway.
  const { today, error, refresh } = useToday(
    clinicId,
    view?.canSwitch === true && workspace === "DOCTOR" ? "doctor" : undefined,
  );
  const patientsSeen = usePatientsSeen(
    workspace === "DOCTOR" && permissions.includes("CLINICAL_VIEW"),
    clinicId,
  );

  // A session that can no longer be refreshed sends the person to sign in, as other screens do.
  useEffect(() => {
    if (error !== undefined) endSession(error);
  }, [error, endSession]);

  if (today === undefined) {
    return (
      <>
        <PageHeader
          title="Today"
          description={`${WORKSPACE_LINES[workspace]} · ${clinic.name}`}
        />
        <QuickActions workspace={workspace} hints={{}} />
        {error !== undefined ? (
          <ErrorNotice error={error} onRetry={refresh} />
        ) : (
          <TodaySkeleton />
        )}
      </>
    );
  }

  const scopeLine = today.scope === "DOCTOR" ? "Your sessions" : clinic.name;
  const showTeam =
    workspace === "OWNER" && permissions.includes("STAFF_MANAGE");
  const overview = (
    <Overview
      today={today}
      timeZone={clinic.timezone}
      permissions={permissions}
      showTeam={showTeam}
    />
  );
  const header = (tabs?: ReactNode) => (
    <>
      <PageHeader
        title="Today"
        description={`${formatDay(today.on_date)} · ${WORKSPACE_LINES[workspace]} · ${scopeLine}`}
        actions={tabs}
      />
      <QuickActions
        workspace={workspace}
        hints={actionHints(today, patientsSeen)}
      />
      {error !== undefined && (
        <div className="mb-4">
          <ErrorNotice
            error={error}
            onRetry={refresh}
            message="These numbers could not be refreshed. They show the last update."
          />
        </div>
      )}
    </>
  );

  if (today.week === null) {
    return (
      <>
        {header()}
        {overview}
      </>
    );
  }
  return (
    <Tabs
      label="Views of the day"
      header={header}
      items={[
        { value: "today", label: "Today", content: overview },
        {
          value: "week",
          label: "Last 7 days",
          content: <Week days={today.week} />,
        },
      ]}
    />
  );
}

/**
 * M10-P5b: how many patients the doctor has seen here (`total` of My patients), for the quick
 * action's line. Asked once; if it fails, the action keeps its plain line.
 */
function usePatientsSeen(
  enabled: boolean,
  clinicId: string | undefined,
): number | undefined {
  const [total, setTotal] = useState<
    { readonly key: string; readonly value: number } | undefined
  >(undefined);
  const key = clinicId ?? "";
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    sessionGet("/api/v1/my-patients", {
      ...(clinicId === undefined ? {} : { clinicId }),
      query: { limit: "1", offset: "0" },
    }).then(
      ({ data }) => {
        if (!cancelled) setTotal({ key, value: data.total });
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [enabled, clinicId, key]);
  return enabled && total?.key === key ? total.value : undefined;
}

/** The quick actions' lines that carry today's figures; the others keep their plain words. */
function actionHints(
  today: Today,
  patientsSeen: number | undefined,
): Readonly<Record<string, string>> {
  const open = today.sessions.filter((s) => s.status === "OPEN").length;
  const booked = today.sessions.reduce((sum, s) => sum + s.counts.total, 0);
  const capacity = today.sessions.reduce((sum, s) => sum + s.capacity, 0);
  const sessions = today.sessions.length;
  const hints: Record<string, string> = {
    "Book an appointment":
      open === 0
        ? "No open session left today"
        : `Choose a time in ${open} open ${open === 1 ? "session" : "sessions"}`,
    "My follow-ups":
      today.follow_ups_pending === 0
        ? "None overdue"
        : `${today.follow_ups_pending} overdue ${today.follow_ups_pending === 1 ? "patient" : "patients"} to call`,
  };
  if (today.scope === "DOCTOR" && sessions > 0) {
    hints["Open my queue"] =
      `${sessions} ${sessions === 1 ? "session" : "sessions"} · ${booked} of ${capacity} booked`;
  }
  if (patientsSeen !== undefined) {
    hints["My patients"] =
      `${patientsSeen} ${patientsSeen === 1 ? "patient" : "patients"} seen · latest first`;
  }
  return hints;
}

function TodaySkeleton() {
  return (
    <div>
      <p role="status" className="sr-only">
        Loading today…
      </p>
      <Skeleton className="h-24" />
      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Skeleton className="h-56 lg:col-span-2" />
        <Skeleton className="h-56" />
      </div>
    </div>
  );
}

function Overview({
  today,
  timeZone,
  permissions,
  showTeam,
}: {
  today: Today;
  timeZone: string;
  permissions: readonly Permission[];
  showTeam: boolean;
}) {
  const { counts } = today;
  const doctorNames = new Map(
    today.sessions.map((s) => [s.doctor_id, s.doctor_name]),
  );
  const showDoctor = doctorNames.size > 1;
  const canBook = permissions.includes("APPOINTMENTS_MANAGE");
  const canSchedule = permissions.includes("SCHEDULES_MANAGE");

  return (
    <div className="today">
      <ul aria-label="Today's appointments" className="today-kpis">
        <Kpi
          label="Waiting"
          value={counts.waiting}
          hint="Arrived, not yet seen"
          tone="waiting"
        />
        <Kpi
          label="In consultation"
          value={counts.in_consultation}
          hint="With the doctor now"
          tone="active"
        />
        <Kpi
          label="Not arrived"
          value={counts.not_arrived}
          hint="Booked for today"
          tone="neutral"
        />
        <Kpi
          label="Completed"
          value={counts.completed}
          hint="Seen today"
          tone="done"
        />
        <Kpi
          label="No-shows"
          value={counts.no_show}
          hint="Did not come"
          tone="missed"
        />
      </ul>

      <div className="today-columns">
        <div className="today-main">
          <Card
            title="Next up"
            action={
              <Link href="/queue" className="today-more">
                Open the queue <span aria-hidden="true">→</span>
              </Link>
            }
          >
            {today.next_patients.length === 0 ? (
              <div className="today-empty">
                <div>
                  <p className="today-empty-title">No one is waiting</p>
                  <p className="today-empty-text">
                    Nobody else is booked for the rest of today.
                  </p>
                </div>
                {canBook && (
                  <Link
                    href="/queue?book=1"
                    className={buttonClasses("primary", "sm")}
                  >
                    Book an appointment
                  </Link>
                )}
              </div>
            ) : (
              <ol className="-mx-1 divide-y divide-line">
                {today.next_patients.map((next) => (
                  <li
                    key={next.appointment_id}
                    className="flex flex-wrap items-center gap-x-3 gap-y-1 px-1 py-2.5"
                  >
                    <span className="min-w-20 rounded-md bg-surface-muted px-2 py-1 text-center text-sm font-semibold tabular-nums text-slate-800">
                      {placeLabel(next, timeZone)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="font-medium text-slate-900">
                        {next.patient_first_name}
                      </span>{" "}
                      <span className="text-sm tabular-nums text-slate-600">
                        {next.patient_code}
                      </span>
                      {showDoctor && (
                        <span className="block text-sm text-slate-600">
                          {doctorNames.get(next.doctor_id)}
                        </span>
                      )}
                    </span>
                    <StatusBadge tone={NEXT_STATUS[next.status].tone}>
                      {NEXT_STATUS[next.status].label}
                    </StatusBadge>
                  </li>
                ))}
              </ol>
            )}
          </Card>

          <SessionsCard
            today={today}
            timeZone={timeZone}
            canSchedule={canSchedule}
          />
        </div>

        <div className="today-side">
          {showTeam && <TeamCard />}
          <FollowUpsCard today={today} />
          {today.last_consultation !== null && (
            <LastConsultationCard
              last={today.last_consultation}
              timeZone={timeZone}
            />
          )}
          {today.dues !== null && <DuesCard dues={today.dues} />}
          {/* M7e-E1: install the app once, Add to Home Screen on an iPhone, Update when ready. */}
          <AppPromptsGate language="en" />
        </div>
      </div>
    </div>
  );
}

/** One of the day's five counts: a card that opens the queue, named by its words ("Waiting 3"). */
function Kpi({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: number;
  hint: string;
  tone: Tone;
}) {
  return (
    <li>
      <Link href="/queue" className="today-kpi">
        <span className="today-kpi-label">
          <span
            aria-hidden="true"
            className={cx("today-dot", TONES[tone].dot)}
          />
          {label}
        </span>
        <m.span
          key={value}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2 }}
          className="today-kpi-value"
        >
          {value}
        </m.span>
        <span className="today-kpi-hint">{hint}</span>
      </Link>
    </li>
  );
}

/**
 * What needs following up: the follow-ups due and today's failed messages as two figures, then any
 * bookings to move and booking requests waiting (M6a-P8, M6b-P5) and the owner's answer rate (R46).
 */
function FollowUpsCard({ today }: { today: Today }) {
  const answered = today.requests_answered_30d;
  const expired = today.requests_expired_30d;
  return (
    <Card
      title="Follow-ups and messages"
      action={
        today.follow_ups_pending > 0 ? (
          <Link href="/follow-ups" className="today-more">
            View {today.follow_ups_pending} <span aria-hidden="true">→</span>
          </Link>
        ) : undefined
      }
    >
      {today.messages_failed === null ? (
        // M10-P5b: a doctor has no clinic message count, so the follow-ups are one row.
        <Link href="/follow-ups" className="today-due-row">
          <span className="min-w-0">
            <span className="today-due-label">
              <span
                aria-hidden="true"
                className={cx("today-dot", TONES.done.dot)}
              />
              Follow-ups due
            </span>
            <span className="today-due-hint">
              Past their follow-up date, not yet seen
            </span>
          </span>
          <span className="today-due-value">
            {today.follow_ups_pending}
            <ChevronRight aria-hidden="true" className="size-5" />
          </span>
        </Link>
      ) : (
        <ul className="today-figures">
          <li>
            <Link
              href="/follow-ups"
              className="today-figure today-figure-brand"
            >
              <span className="today-figure-label">Follow-ups due</span>
              <span className="today-figure-value">
                {today.follow_ups_pending}
              </span>
            </Link>
          </li>
          {today.messages_failed !== null && (
            <li>
              <div
                className={cx(
                  "today-figure",
                  today.messages_failed > 0 && "today-figure-danger",
                )}
              >
                <span className="today-figure-label">
                  Messages failed today
                </span>
                <span className="today-figure-value">
                  {today.messages_failed}
                </span>
              </div>
            </li>
          )}
        </ul>
      )}
      {(today.bookings_to_move !== null && today.bookings_to_move > 0) ||
      (today.booking_requests_open !== null &&
        today.booking_requests_open > 0) ||
      (answered !== null && expired !== null && answered + expired > 0) ? (
        <ul className="-mx-3 mt-3 space-y-0.5">
          {today.bookings_to_move !== null && today.bookings_to_move > 0 && (
            // M6a-P8 (FR-APT-09): closed by leave or a schedule change; move or cancel each.
            <StatTile
              layout="row"
              label="Bookings to move"
              value={today.bookings_to_move}
              hint="In sessions closed by leave or a schedule change"
              tone="danger"
              href="/bookings-to-move"
            />
          )}
          {today.booking_requests_open !== null &&
            today.booking_requests_open > 0 && (
              // M6b-P5 (R45): what patients asked for on the clinic page, waiting for an answer.
              <StatTile
                layout="row"
                label="Booking requests waiting"
                value={today.booking_requests_open}
                hint="Answer before the reply-by time"
                tone="waiting"
                href="/booking-requests"
              />
            )}
          {answered !== null && expired !== null && answered + expired > 0 && (
            // R46: the share answered before the deadline; owners only.
            <StatTile
              layout="row"
              label="Requests answered in time"
              value={`${Math.round((100 * answered) / (answered + expired))}%`}
              hint={`Last 30 days · ${expired} expired unanswered`}
              tone={expired > 0 ? "waiting" : "done"}
            />
          )}
        </ul>
      ) : null}
    </Card>
  );
}

/**
 * M10-P5b: the doctor's latest completed visit, who and when only (developer's Q3: Today shows no
 * clinical content), with the way back to it.
 */
function LastConsultationCard({
  last,
  timeZone,
}: {
  last: NonNullable<Today["last_consultation"]>;
  timeZone: string;
}) {
  return (
    <Card
      title="Last consultation"
      action={
        <StatusBadge tone="done">
          {last.locked ? "Completed · locked" : "Completed"}
        </StatusBadge>
      }
    >
      <div className="today-last">
        <Avatar name={last.patient_first_name} />
        <p className="min-w-0 flex-1">
          <span className="today-last-name">{last.patient_first_name}</span>{" "}
          <span className="today-last-code">{last.patient_code}</span>
          <span className="today-last-when">
            {formatDateTime(last.completed_at, timeZone)}
          </span>
        </p>
        <Link href={`/visits/${last.visit_id}`} className="today-view">
          Open
          <span className="sr-only">
            : {last.patient_first_name}&apos;s consultation
          </span>
        </Link>
      </div>
    </Card>
  );
}

/** M10-P5a: what patients owe, across how many patients and bills; it opens Dues. */
function DuesCard({ dues }: { dues: NonNullable<Today["dues"]> }) {
  const who =
    dues.total_paise === 0
      ? "Nobody owes the clinic"
      : `${dues.patients} ${dues.patients === 1 ? "patient owes" : "patients owe"} across ${dues.bills} ${dues.bills === 1 ? "bill" : "bills"}`;
  return (
    <section aria-labelledby="today-dues" className="today-dues">
      <Link href="/dues" className="today-dues-link">
        <span className="min-w-0">
          <h2 id="today-dues" className="today-dues-label">
            Pending dues
          </h2>
          <span className="today-dues-value">
            {formatPaise(dues.total_paise)}
          </span>
          <span className="today-dues-who">
            {who} <span aria-hidden="true">→</span>
          </span>
        </span>
        <span aria-hidden="true" className="today-dues-icon">
          <Wallet className="size-5" />
        </span>
      </Link>
    </section>
  );
}

function SessionsCard({
  today,
  timeZone,
  canSchedule,
}: {
  today: Today;
  timeZone: string;
  canSchedule: boolean;
}) {
  const open = today.sessions.filter((s) => s.status === "OPEN").length;
  const modes = [
    ...new Set(
      today.sessions.map((s) => (s.mode === "SLOTS" ? "slots" : "tokens")),
    ),
  ];
  return (
    <Card
      title={today.scope === "DOCTOR" ? "Your sessions" : "Today's sessions"}
      className="today-sessions"
      action={
        today.sessions.length > 0 ? (
          <span className="today-meta">
            {open} open {open === 1 ? "session" : "sessions"} ·{" "}
            {modes.join(" and ")} mode
          </span>
        ) : undefined
      }
    >
      {today.sessions.length === 0 ? (
        <EmptyState
          icon={<CalendarDays className="size-5" />}
          title="No sessions today"
          action={
            canSchedule ? (
              <Link
                href="/settings/schedule"
                className={buttonClasses("secondary", "sm")}
              >
                Open schedule settings
              </Link>
            ) : undefined
          }
        >
          Sessions come from each doctor&apos;s weekly schedule.
        </EmptyState>
      ) : (
        <ul className="today-session-list">
          {today.sessions.map((s) => (
            <SessionRow key={s.id} session={s} timeZone={timeZone} />
          ))}
        </ul>
      )}
    </Card>
  );
}

/**
 * One session: who and when, its status in words, how full it is and a way to its queue. The bar
 * repeats the "11 of 20 booked" line for the eye; the line is what screen readers read.
 */
function SessionRow({
  session: s,
  timeZone,
}: {
  session: TodaySession;
  timeZone: string;
}) {
  const filled =
    s.capacity > 0
      ? Math.min(100, Math.round((100 * s.counts.total) / s.capacity))
      : 0;
  return (
    <li className="today-session">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="inline-flex items-center gap-1.5 font-medium tabular-nums text-slate-900">
            <Clock aria-hidden="true" className="size-4 text-slate-500" />
            {sessionHours(s, timeZone)}
          </span>
          {/* Also in the doctor's own view: it confirms whose sessions these are (FR-UX-06). */}
          <span className="text-slate-700">· {s.doctor_name}</span>
          <StatusBadge tone={SESSION_STATUS[s.status].tone}>
            {SESSION_STATUS[s.status].label}
          </StatusBadge>
        </div>
        <p className="mt-1 text-sm tabular-nums text-slate-700">
          {s.counts.total} of {s.capacity} booked · {s.counts.waiting} waiting ·{" "}
          {s.counts.completed} completed
        </p>
        <div aria-hidden="true" className="today-fill">
          <div className="today-fill-bar" style={{ width: `${filled}%` }} />
        </div>
      </div>
      <Link href={`/queue?doctor=${s.doctor_id}`} className="today-view">
        View queue
        <span className="sr-only">
          : {sessionHours(s, timeZone)}, {s.doctor_name}
        </span>
      </Link>
    </li>
  );
}

/** The last 7 days: a small bar chart for the eye and the same numbers as a table for everyone. */
function Week({ days }: { days: readonly Day[] }) {
  const most = Math.max(1, ...days.map((d) => d.appointments));
  const withMessages = days.some((d) => d.messages_sent !== null);
  return (
    <Card title="Last 7 days" description="Appointments each day, oldest first">
      <div
        aria-hidden="true"
        className="mb-5 flex h-36 items-end gap-2 border-b border-line pb-px"
      >
        {days.map((d) => (
          <div
            key={d.on_date}
            className="flex h-full flex-1 flex-col items-center justify-end gap-1"
          >
            <span className="text-xs font-semibold tabular-nums text-slate-700">
              {d.appointments}
            </span>
            <m.div
              initial={{ scaleY: 0 }}
              animate={{ scaleY: 1 }}
              transition={{ duration: 0.3 }}
              style={{
                height: `${Math.max(4, (d.appointments / most) * 96)}px`,
                originY: 1,
              }}
              className="w-full max-w-12 rounded-t-md bg-brand-500"
            />
          </div>
        ))}
      </div>
      <div aria-hidden="true" className="-mt-4 mb-4 flex gap-2">
        {days.map((d) => (
          <span
            key={d.on_date}
            className="flex-1 text-center text-xs text-slate-600"
          >
            {formatDay(d.on_date).split(",")[0]}
          </span>
        ))}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[26rem] text-left text-sm">
          <caption className="sr-only">
            Appointments, completed visits, no-shows and messages each day
          </caption>
          <thead className="bg-surface-muted text-slate-700">
            <tr>
              <th scope="col" className="px-2 py-2 font-semibold">
                Day
              </th>
              <th scope="col" className="px-2 py-2 font-semibold">
                Appointments
              </th>
              <th scope="col" className="px-2 py-2 font-semibold">
                Completed
              </th>
              <th scope="col" className="px-2 py-2 font-semibold">
                No-show rate
              </th>
              {withMessages && (
                <th scope="col" className="px-2 py-2 font-semibold">
                  Messages sent
                </th>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-line tabular-nums">
            {days.map((d) => (
              <tr key={d.on_date}>
                <th scope="row" className="px-2 py-2 font-medium">
                  {formatDay(d.on_date)}
                </th>
                <td className="px-2 py-2">{d.appointments}</td>
                <td className="px-2 py-2">{d.completed}</td>
                <td className="px-2 py-2">{noShowRate(d)}</td>
                {withMessages && (
                  <td className="px-2 py-2">{d.messages_sent ?? "–"}</td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

const WORKSPACE_LINES: Readonly<Record<Workspace, string>> = {
  OWNER: "Clinic overview",
  DOCTOR: "My day",
  FRONT_DESK: "Front desk",
};

/**
 * Each workspace's three first actions (decision 4A, FR-UX-05). M10-P5a: a row of three cards
 * under the title, as the front desk mockup draws them, each with an icon, its name and a line
 * saying what it does; the first is the page's one primary action.
 */
function QuickActions({
  workspace,
  hints,
}: {
  workspace: Workspace;
  hints: Readonly<Record<string, string>>;
}) {
  const openRegister = useRegisterPatient();
  return (
    <nav aria-label="Quick actions" className="today-actions-nav">
      <ul className="today-actions">
        {QUICK_ACTIONS[workspace].map((action, index) => {
          const look = ACTION_LOOKS[action.label];
          const Icon = look?.icon ?? ArrowRight;
          const hint = hints[action.label] ?? look?.hint;
          const body = (
            <>
              <span aria-hidden="true" className="today-action-icon">
                <Icon className="size-4" />
              </span>
              <span className="today-action-text">
                <span className="today-action-title">{action.label}</span>
                {hint !== undefined && (
                  <span className="today-action-hint">{hint}</span>
                )}
              </span>
              <ArrowRight aria-hidden="true" className="today-action-arrow" />
            </>
          );
          const className = cx(
            "today-action",
            index === 0 && "today-action-primary",
          );
          return (
            <li key={action.label}>
              {action.kind === "register" ? (
                openRegister !== null && (
                  <button
                    type="button"
                    className={className}
                    onClick={() => openRegister()}
                  >
                    {body}
                  </button>
                )
              ) : (
                <Link
                  href={action.kind === "link" ? action.href : "/queue"}
                  className={className}
                >
                  {body}
                </Link>
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** What each quick action shows beside its name (by its label, as QUICK_ACTIONS names them). */
const ACTION_LOOKS: Readonly<
  Record<string, { readonly icon: LucideIcon; readonly hint: string }>
> = {
  "Register a patient": { icon: UserPlus, hint: "Create a new patient record" },
  "Book an appointment": {
    icon: CalendarPlus,
    hint: "Choose a time in a session",
  },
  "Add a walk-in": { icon: Footprints, hint: "Check in straight to the queue" },
  "Open my queue": { icon: ListOrdered, hint: "Your patients today" },
  "My patients": { icon: Users, hint: "Everyone you have seen" },
  "My follow-ups": { icon: CalendarClock, hint: "Due for a review" },
  "Invite someone": { icon: UserPlus, hint: "Add a doctor or front desk" },
  "Schedule settings": {
    icon: CalendarDays,
    hint: "Hours, leave and extra sessions",
  },
  "See the queue": { icon: ListOrdered, hint: "Today's patients, live" },
};

/**
 * The owner's view of their staff (FR-UX-01): who is active, and invitations still open. Its own
 * section: it loads, fails and retries without touching the rest of Today (DESIGN.md §8a).
 */
function TeamCard() {
  const api = useTeamApi();
  const { endSession } = useSession();
  const [state, setState] = useState<
    | { readonly kind: "loading" }
    | { readonly kind: "failed"; readonly error: unknown }
    | {
        readonly kind: "ready";
        readonly active: number;
        readonly invited: number;
      }
  >({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => {
    setState({ kind: "loading" });
    setAttempt((n) => n + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;
    api.list().then(
      (members) => {
        if (cancelled) return;
        setState({
          kind: "ready",
          active: members.filter((m) => m.status === "ACTIVE").length,
          invited: members.filter((m) => m.status === "INVITED").length,
        });
      },
      (failure: unknown) => {
        if (cancelled || endSession(failure)) return;
        setState({ kind: "failed", error: failure });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [api, endSession, attempt]);

  return (
    <Card title="Team">
      {state.kind === "loading" ? (
        <div>
          <p role="status" className="sr-only">
            Loading the team…
          </p>
          <Skeleton className="h-12" />
          <Skeleton className="mt-2 h-12" />
        </div>
      ) : state.kind === "failed" ? (
        <ErrorNotice
          error={state.error}
          onRetry={retry}
          message="The team could not be loaded."
        />
      ) : (
        <ul aria-label="Team" className="-mx-3 -my-1 space-y-0.5">
          <StatTile
            layout="row"
            label="Team members"
            value={state.active}
            hint="Active in this clinic"
            href="/team"
          />
          <StatTile
            layout="row"
            label="Invitations open"
            value={state.invited}
            hint="Not accepted yet"
            tone={state.invited > 0 ? "waiting" : "neutral"}
            href="/team"
          />
        </ul>
      )}
    </Card>
  );
}
