"use client";

import { UserPlus } from "lucide-react";
import type { ReactNode } from "react";

import { ROLE_LABELS } from "@/features/auth/labels";
import type { Membership } from "@/features/auth/landing";
import { useSession } from "@/features/auth/SessionProvider";
import { NotificationBell } from "@/features/notifications/NotificationBell";
import { PatientSearch } from "@/features/patients/PatientSearch";
import { TrialNotice } from "@/features/plan/PlanPage";
import { RegisterPatientProvider, useRegisterPatient } from "@/features/patients/RegisterPatientProvider";

import "./clinic.css";
import { useOptionalClinic } from "./ClinicGate";
import { ClinicSwitcher } from "./ClinicSwitcher";
import { visibleNav } from "./nav";
import { ProfileCard } from "./ProfileCard";
import { displayName, RolePill, Shell, type ShellLink } from "./Shell";
import { shortRupees, useClinicCounts, type ClinicCounts } from "./useClinicCounts";
import { WORKSPACE_NAV } from "./workspace";
import { useWorkspace } from "./WorkspaceProvider";
import { WorkspaceSwitch } from "./WorkspaceSwitch";

/**
 * The clinic dashboard frame (M6-P1, decision 4A) on the shared `Shell`: who and where you are,
 * the switcher for people in several clinics, the role's navigation, and sign-out. Shows the
 * person's name and role, never their phone number or email.
 *
 * M10-P5a (issue #108), to mediease_front_desk_redesign.html, for every clinic role: the header
 * has the clinic's name and role pill, the patient search in the middle (`/` focuses it),
 * *Register patient* as its main button (roles that manage patients), the light/dark switch and
 * the bell. Who you are and Sign out are in a profile card at the sidebar's foot, with the
 * clinic's date and time zone. The sidebar's badges come from `GET /clinic/counts`: Queue (still
 * to see), Booking requests (open), Follow-ups (due) and Dues (the total, rounded). Phones keep
 * the menu drawer (decision D5).
 */
export function AppShell({ membership, children }: { membership: Membership; children: ReactNode }) {
  const { identity, selectClinic } = useSession();
  const clinic = useOptionalClinic();
  const clinicReady = clinic !== null;
  const managesPatients = membership.permissions.includes("PATIENTS_MANAGE");
  const view = useWorkspace();
  const workspace = view?.workspace ?? membership.role;
  const counts = useClinicCounts(clinicReady, view?.canSwitch === true && workspace === "DOCTOR" ? "doctor" : undefined);
  const links = withBadges(visibleNav(membership.permissions, WORKSPACE_NAV[workspace]), counts);
  const name = displayName(identity.user.full_name);
  const role = ROLE_LABELS[membership.role];

  return (
    <RegisterPatientProvider enabled={managesPatients}>
      <Shell
        frameClass="clinic-frame"
        navLabel="Main"
        links={links}
        person={identity.user.full_name}
        identity={
          <>
            {identity.memberships.length > 1 ? (
              <ClinicSwitcher memberships={identity.memberships} activeClinicId={membership.clinic_id} onSelect={selectClinic} />
            ) : (
              <span className="clinic-frame-name">{membership.clinic_name}</span>
            )}
            <RolePill className="max-sm:hidden">{role}</RolePill>
            {view?.canSwitch === true && <WorkspaceSwitch workspace={workspace} onSwitch={view.switchTo} />}
          </>
        }
        {...(clinicReady && managesPatients ? { tools: <PatientSearch /> } : {})}
        {...(clinicReady
          ? {
              actions: (
                <>
                  {managesPatients && <RegisterButton />}
                  <NotificationBell />
                </>
              ),
            }
          : {})}
        footer={<ProfileCard name={name} role={`${role} · ${membership.clinic_name}`} note={clinic === null ? null : clinicDay(clinic.timezone)} />}
        notice={
          membership.clinic_status === "ONBOARDING" ? (
            <p className="border-b border-amber-700 bg-amber-50 px-4 py-2 text-amber-950">Setup for this clinic is still in progress.</p>
          ) : clinicReady && membership.permissions.includes("CLINIC_MANAGE") ? (
            // M6d-P7 (D5): an ended trial, said to owners only.
            <TrialNotice />
          ) : undefined
        }
      >
        {children}
      </Shell>
    </RegisterPatientProvider>
  );
}

/** The sidebar's counts on their links; none is shown before the first answer or at zero. */
export function withBadges(items: readonly ShellLink[], counts: ClinicCounts | undefined): readonly ShellLink[] {
  if (counts === undefined) return items;
  return items.map((item) => {
    switch (item.href) {
      case "/queue":
        return { ...item, badge: counts.queue_remaining, badgeLabel: "still to see" };
      case "/booking-requests":
        return counts.booking_requests_open === null ? item : { ...item, badge: counts.booking_requests_open, badgeLabel: "open" };
      case "/follow-ups":
        return { ...item, badge: counts.follow_ups_due, badgeLabel: "due", badgeTone: "brand" };
      case "/dues":
        return counts.dues_paise === null
          ? item
          : { ...item, badge: counts.dues_paise, badgeText: shortRupees(counts.dues_paise), badgeLabel: "owed" };
      default:
        return item;
    }
  });
}

/** "Fri, 25 Dec 2026 · Asia/Kolkata": the clinic's own day, under the profile card. */
export function clinicDay(timeZone: string, now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-IN", {
    timeZone,
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).formatToParts(now);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? "";
  return `${part("weekday")}, ${part("day")} ${part("month")} ${part("year")} · ${timeZone}`;
}

/** The header's main button (FR-PAT-01): on a phone the icon alone; the button keeps its name. */
function RegisterButton() {
  const openRegister = useRegisterPatient();
  if (openRegister === null) return null;
  return (
    <button type="button" className="clinic-frame-register" onClick={() => openRegister()}>
      <UserPlus aria-hidden="true" className="clinic-frame-icon" />
      <span className="clinic-frame-register-label">Register patient</span>
    </button>
  );
}
