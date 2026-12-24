import { HeartPulse, Stethoscope } from "lucide-react";

import { PATIENT_SIGN_IN_PATH, STAFF_SIGN_IN_PATH } from "@/lib/auth/sign-in-paths";

export type SignInRole = "staff" | "patient";

export interface SignInIntroWords {
  /** The line under the logo: who this tab is for. */
  readonly forWhom: string;
  /** The switch's name for screen readers. */
  readonly switchLabel: string;
  readonly staffTab: string;
  readonly patientTab: string;
}

export const STAFF_INTRO: SignInIntroWords = {
  forWhom: "For clinic staff · Owner, Doctor, Front desk & Ops",
  switchLabel: "Account type",
  staffTab: "Clinic staff",
  patientTab: "Patient",
};

/**
 * The sign-in page's top, under the logo (M10-P3, issue #104; mediease_unified_signin_redesign.html):
 * who the tab is for, and the Clinic staff | Patient switch. Staff and patients keep separate
 * sign-ins and sessions (ADR-0015): the switch is two links, so each tab is its own page with only
 * its own form. They are plain links on purpose, not client navigation: the two tabs are rendered
 * by different layouts (the patient tab under the portal's, src/proxy.ts), and a full load keeps
 * each tab's scripts and font separate. The chosen one is marked `aria-current="page"`.
 */
export function SignInIntro({ role, words }: { role: SignInRole; words: SignInIntroWords }) {
  return (
    <>
      <p className="me-auth-for">{words.forWhom}</p>
      <nav aria-label={words.switchLabel} className="me-role-switch">
        <a href={STAFF_SIGN_IN_PATH} aria-current={role === "staff" ? "page" : undefined}>
          <Stethoscope aria-hidden="true" className="size-3.5 shrink-0" />
          {words.staffTab}
        </a>
        <a href={PATIENT_SIGN_IN_PATH} aria-current={role === "patient" ? "page" : undefined}>
          <HeartPulse aria-hidden="true" className="size-3.5 shrink-0" />
          {words.patientTab}
        </a>
      </nav>
    </>
  );
}
