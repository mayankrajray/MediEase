"use client";

import { useRef, useState } from "react";

import { looksLikeEmail } from "@/components/ui/Field";
import { apiPost } from "@/lib/api/client";
import type { FormWords } from "@/lib/i18n/portal";

export type AccountKind = "staff" | "patient";

const REQUEST_PATH = {
  staff: "/api/v1/auth/password-reset",
  patient: "/api/v1/portal/auth/password-reset",
} as const;

/**
 * Asking for a reset link (M6a-P4, FR-AUTH-05, ADR-0016 decision 7), for the forgot-password page
 * and the sign-in page's dialog (M10-P3). The API answers the same way whether or not the address
 * has an account, so `sent` says nothing about the account. The address is checked before sending
 * (missing, or not shaped like an email).
 */
export function useForgotPassword(kind: AccountKind, form: FormWords, initialEmail = "") {
  const [email, setEmail] = useState(initialEmail);
  const [touched, setTouched] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const emailRef = useRef<HTMLInputElement>(null);

  const problem = email.trim() === "" ? form.emailMissing : looksLikeEmail(email) ? undefined : form.emailInvalid;

  async function submit() {
    if (submitting) return;
    setTouched(true);
    if (problem !== undefined) {
      emailRef.current?.focus();
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await apiPost(REQUEST_PATH[kind], { email: email.trim() });
      setSent(true);
    } catch (failure) {
      setError(failure);
    } finally {
      setSubmitting(false);
    }
  }

  return {
    email,
    setEmail,
    touched,
    setTouched,
    submitting,
    sent,
    error,
    emailRef,
    emailError: touched ? problem : undefined,
    submit,
  };
}
