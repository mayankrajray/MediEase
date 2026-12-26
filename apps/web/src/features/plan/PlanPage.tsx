"use client";

import { X } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import { PageHeader } from "@/components/ui/PageHeader";
import { ErrorNotice } from "@/features/auth/ErrorNotice";
import { useSession } from "@/features/auth/SessionProvider";
import { useClinic } from "@/features/shell/ClinicGate";
import { formatDateTime } from "@/lib/format/time";

import { trialText, useSubscriptionApi, type Subscription } from "./api";

function used(n: number, of: number | null): string {
  return of === null ? `${n} (no limit)` : `${n} of ${of}`;
}

/**
 * *Plan* (M6d-P7; FR-SUB-01; plans R6): the owner's plan, what the clinic uses of it and the
 * trial. MediEase changes the plan (R8); nothing here does.
 */
export function PlanPage() {
  const api = useSubscriptionApi();
  const clinic = useClinic();
  const { endSession } = useSession();
  const [subscription, setSubscription] = useState<Subscription | undefined>(undefined);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    let cancelled = false;
    api.get().then(
      (s) => {
        if (!cancelled) setSubscription(s);
      },
      (failure: unknown) => {
        if (!cancelled && !endSession(failure)) setError(failure);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [api, endSession]);

  const trial = subscription === undefined ? undefined : trialText(subscription);
  return (
    <section className="space-y-4">
      <PageHeader title="Plan" description={subscription?.plan_name} />
      {error !== null && <ErrorNotice error={error} />}
      {subscription === undefined && error === null && <p role="status">Loading the plan…</p>}
      {subscription !== undefined && (
        <div className="space-y-4 rounded-card border border-slate-200 bg-surface p-4 shadow-card">
          <dl className="grid gap-3 sm:grid-cols-2">
            <div>
              <dt className="text-sm font-medium text-slate-700">Doctors</dt>
              <dd className="text-lg font-semibold">{used(subscription.usage.doctors, subscription.limits.doctors)}</dd>
            </div>
            <div>
              <dt className="text-sm font-medium text-slate-700">People in the team (you included)</dt>
              <dd className="text-lg font-semibold">{used(subscription.usage.users, subscription.limits.users)}</dd>
            </div>
          </dl>
          {trial !== undefined && (
            <p className={subscription.trial_state === "ENDED" ? "font-medium text-amber-900" : "text-slate-800"}>
              {trial}
              {subscription.trial_ends_at !== null &&
                ` (${subscription.trial_state === "ENDED" ? "ended" : "ends"} ${formatDateTime(subscription.trial_ends_at, clinic.timezone)})`}
            </p>
          )}
          <p className="text-slate-700">Invited people count until they join or are removed. To change the plan of {clinic.name}, contact MediEase.</p>
        </div>
      )}
    </section>
  );
}

/** M6d-P7 (D5): an ended trial is said to owners on every page; nothing is locked. */
export function TrialNotice() {
  const api = useSubscriptionApi();
  const [ended, setEnded] = useState(false);
  // M10-P5c: once gone (by the timer or the button) it stays gone for this browser session.
  const [phase, setPhase] = useState<"shown" | "leaving" | "gone">(() => (trialNoticeDismissed() ? "gone" : "shown"));
  useEffect(() => {
    if (phase === "gone") return;
    let cancelled = false;
    api.get().then(
      (s) => {
        if (!cancelled) setEnded(s.trial_state === "ENDED");
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [api, phase]);
  useEffect(() => {
    if (phase !== "leaving") return;
    const timer = window.setTimeout(() => setPhase("gone"), TRIAL_NOTICE_FADE_MS);
    return () => window.clearTimeout(timer);
  }, [phase]);

  const dismiss = useCallback(() => {
    rememberTrialNoticeDismissed();
    setPhase("leaving");
  }, []);
  // The blue line's own end, from the browser's event (one listener, whatever renders it).
  const timer = useRef<HTMLSpanElement | null>(null);
  useEffect(() => {
    const line = timer.current;
    if (line === null) return;
    line.addEventListener("animationend", dismiss);
    return () => line.removeEventListener("animationend", dismiss);
  }, [dismiss, ended, phase]);

  if (!ended || phase === "gone") return null;
  return (
    // A floating card under the header (clinic.css): the blue line fills over 12 s and the card
    // leaves when it is full; pointing at it or tabbing into it pauses the line (WCAG 2.2.1).
    <div role="status" className="trial-toast" data-leaving={phase === "leaving" ? "" : undefined}>
      <p className="trial-toast-text">
        Your free trial has ended. Everything keeps working; contact MediEase to choose your plan.{" "}
        <Link href="/settings/plan" className="trial-toast-link" onClick={dismiss}>
          See your plan
        </Link>
      </p>
      <button type="button" className="trial-toast-close" aria-label="Dismiss" onClick={dismiss}>
        <X aria-hidden="true" className="size-4" />
      </button>
      <span ref={timer} aria-hidden="true" className="trial-toast-timer" />
    </div>
  );
}

const TRIAL_NOTICE_KEY = "mediease.trial-notice.dismissed";
const TRIAL_NOTICE_FADE_MS = 250;

function trialNoticeDismissed(): boolean {
  try {
    return window.sessionStorage.getItem(TRIAL_NOTICE_KEY) === "1";
  } catch {
    return false;
  }
}

function rememberTrialNoticeDismissed(): void {
  try {
    window.sessionStorage.setItem(TRIAL_NOTICE_KEY, "1");
  } catch {
    // Not remembered: it shows again on the next page load.
  }
}
