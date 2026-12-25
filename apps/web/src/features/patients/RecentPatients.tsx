"use client";

import { CalendarClock, Users, Wallet } from "lucide-react";
import Link from "next/link";
import { type ReactNode, useEffect, useState } from "react";

import { ListSkeleton } from "@/components/ui/Skeleton";
import { ErrorNotice } from "@/features/auth/ErrorNotice";
import { useSession } from "@/features/auth/SessionProvider";
import { useClinic } from "@/features/shell/ClinicGate";
import { formatPaise } from "@/lib/format/money";
import { formatDay, formatDayTime } from "@/lib/format/time";

import { usePatientApi, type RecentPatients as Recent } from "./api";
import { clinicToday } from "./fields";
import { patientPath } from "./RegisterPatientDrawer";

/** The window the Patients screen opens on (decision D4): a week, today included. */
export const RECENT_DAYS = 7;

type Group = Recent["groups"][number];
type Seen = Group["patients"][number];

type Load =
  | { readonly status: "loading" }
  | { readonly status: "ready"; readonly recent: Recent }
  | { readonly status: "failed"; readonly error: unknown };

/**
 * M10-P5a (decision D4): the patients seen in the last 7 days, by the doctor who saw them, each a
 * card with the name, the code and what the desk acts on: a follow-up due or ahead, or what they
 * owe, else when they were last seen. Anyone seen earlier is found with the search above. Who and
 * when only (GET /patients/recent); the card opens the patient's profile.
 */
export function RecentPatients() {
  const api = usePatientApi();
  const { endSession } = useSession();
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    api.recent(RECENT_DAYS).then(
      (recent) => {
        if (!cancelled) setLoad({ status: "ready", recent });
      },
      (error: unknown) => {
        if (!cancelled && !endSession(error)) setLoad({ status: "failed", error });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [api, endSession, attempt]);

  if (load.status === "loading") return <ListSkeleton label="Loading this week's patients…" rows={3} />;
  if (load.status === "failed") {
    return (
      <ErrorNotice
        error={load.error}
        onRetry={() => {
          setLoad({ status: "loading" });
          setAttempt((n) => n + 1);
        }}
      />
    );
  }
  const { groups, since } = load.recent;
  if (groups.length === 0) {
    return (
      <p role="status" className="patients-none">
        Nobody was seen since {formatDay(since)}. Find anyone else with the search.
      </p>
    );
  }
  return (
    <div className="patients-groups">
      {groups.map((group) => (
        <DoctorGroup key={group.doctor.id} group={group} />
      ))}
    </div>
  );
}

function DoctorGroup({ group }: { group: Group }) {
  const headingId = `recent-${group.doctor.id}`;
  return (
    <section aria-labelledby={headingId} className="patients-group">
      <h2 id={headingId} className="patients-group-title">
        <span>{group.doctor.display_name}</span>
        <span className="patients-group-count">
          {group.patients.length}
          {group.more ? "+" : ""} {group.patients.length === 1 && !group.more ? "patient" : "patients"}
        </span>
      </h2>
      <ul className="patients-grid">
        {group.patients.map((patient) => (
          <PatientCard key={patient.id} patient={patient} />
        ))}
      </ul>
      {group.more && <p className="patients-more">More were seen this week than fit here; find them with the search.</p>}
    </section>
  );
}

function PatientCard({ patient }: { patient: Seen }) {
  const clinic = useClinic();
  const today = clinicToday(clinic.timezone);
  const note = cardNote(patient, today, clinic.timezone);
  return (
    <li>
      <Link href={patientPath(patient.id)} className="patients-card">
        <span className="patients-card-main">
          <span className="patients-card-name">{patient.full_name}</span>
          <span className="patients-card-code">{patient.code}</span>
          <span className={`patients-card-note patients-card-note-${note.tone}`}>
            {note.icon}
            {note.text}
          </span>
        </span>
        <span className="patients-card-chip">{patient.visits === 1 ? "1 visit" : `${patient.visits} visits`}</span>
      </Link>
    </li>
  );
}

/** What the card says under the code: a follow-up due, what they owe, a follow-up ahead, or when. */
export function cardNote(
  patient: Pick<Seen, "next_follow_up" | "due_paise" | "last_visit_at">,
  today: string,
  timeZone: string,
): { readonly text: string; readonly tone: "due" | "owes" | "ahead" | "seen"; readonly icon: ReactNode } {
  const follow = patient.next_follow_up;
  if (follow !== null && follow <= today) {
    return { text: `Follow-up due ${formatDay(follow)}`, tone: "due", icon: <CalendarClock aria-hidden="true" className="patients-card-icon" /> };
  }
  if (patient.due_paise > 0) {
    return { text: `${formatPaise(patient.due_paise)} due`, tone: "owes", icon: <Wallet aria-hidden="true" className="patients-card-icon" /> };
  }
  if (follow !== null) {
    return { text: `Follow-up on ${formatDay(follow)}`, tone: "ahead", icon: <CalendarClock aria-hidden="true" className="patients-card-icon" /> };
  }
  return { text: `Last seen ${formatDayTime(patient.last_visit_at, timeZone)}`, tone: "seen", icon: <Users aria-hidden="true" className="patients-card-icon" /> };
}
