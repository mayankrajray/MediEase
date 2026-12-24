"use client";

import { CircleCheck } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, type FormEvent } from "react";

import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/Field";
import { FORGOT_EN, FORM_EN, type ForgotWords, type FormWords } from "@/lib/i18n/portal";

import { ErrorNotice } from "./ErrorNotice";
import { isRetryable } from "./messages";
import { useForgotPassword, type AccountKind } from "./useForgotPassword";

export type { AccountKind } from "./useForgotPassword";

/**
 * "Forgot password?" (M6a-P4, FR-AUTH-05, ADR-0016 decision 7). The API answers the same way
 * whether or not the address has an account, so this page says the same thing either way.
 *
 * M7c-P7 (M2): the address is checked when the person leaves the field and before sending (missing
 * or not shaped like an email), with the reason under the field; the confirmation is a success
 * message that keeps the way back to sign-in. M10-P3: the sending is shared with the sign-in
 * page's dialog (useForgotPassword); this page stays for direct links.
 */export function ForgotPasswordForm({
  kind,
  signInHref,
  words = FORGOT_EN,
  form = FORM_EN,
}: {
  kind: AccountKind;
  signInHref: string;
  /** The patient pages pass Hindi when the portal's language is Hindi (M6b-P2); staff keep English. */
  words?: ForgotWords;
  form?: FormWords;
}) {
  const { email, setEmail, touched, setTouched, submitting, sent, error, emailRef, emailError, submit } =
    useForgotPassword(kind, form);
  const alertRef = useRef<HTMLDivElement>(null);
  const doneRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (error !== null) alertRef.current?.focus();
  }, [error]);
  useEffect(() => {
    if (sent) doneRef.current?.focus();
  }, [sent]);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submit();
  }

  return (
    <section aria-labelledby="forgot-heading" className="me-auth-section space-y-5">
      <h1 id="forgot-heading" className="me-auth-title">
        {words.heading}
      </h1>
      {sent ? (
        <p
          ref={doneRef}
          tabIndex={-1}
          role="status"
          className="flex gap-3 rounded-xl border border-success-line bg-success-soft p-4 text-pretty text-slate-900"
        >
          <CircleCheck aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-success" />
          <span>{words.sent}</span>
        </p>
      ) : (
        <>
          <p className="me-auth-lead !mt-1.5">{words.help}</p>
          {error !== null && (
            <ErrorNotice
              id="forgot-error"
              ref={alertRef}
              error={error}
              {...(isRetryable(error) ? { onRetry: () => void submit() } : {})}
            />
          )}
          <form onSubmit={onSubmit} className="space-y-5" noValidate>
            <TextField
              id="forgot-email"
              label={words.email}
              type="email"
              inputMode="email"
              autoComplete="email"
              autoCapitalize="none"
              spellCheck={false}
              required
              value={email}
              onChange={setEmail}
              onBlur={() => setTouched(email.trim() !== "" || touched)}
              error={emailError}
              inputRef={emailRef}
            />
            {/* The sign-in frame's ink button (auth-frame.css), for staff and patients (M10-P3). */}
            <Button type="submit" variant="primary" size="lg" className="me-btn-dark me-btn-tall w-full" loading={submitting}>
              {submitting ? words.sending : words.send}
            </Button>
          </form>
        </>
      )}
      <p className="me-signin-foot text-center">
        <Link href={signInHref} className="me-signin-link">
          {words.back}
        </Link>
      </p>
    </section>
  );
}
