"use client";

import { CircleCheck, KeyRound, X } from "lucide-react";
import { useEffect, useId, useRef, type FormEvent } from "react";
import { createPortal } from "react-dom";

import { Button } from "@/components/ui/Button";
import type { ForgotWords, FormWords } from "@/lib/i18n/portal";

import { ErrorNotice } from "./ErrorNotice";
import { isRetryable } from "./messages";
import { SignInTextField } from "./SignInFields";
import { useForgotPassword, type AccountKind } from "./useForgotPassword";

/**
 * The sign-in page's "Forgot password?" (M10-P3, issue #104; mediease_unified_signin_redesign.html):
 * a dialog over the card that asks for a reset link for the tab's kind of account, the staff or the
 * patient one (separate endpoints, ADR-0015). It says the same thing whether or not the address has
 * an account, as the forgot-password page does (M6a-P4). On a native `<dialog>` (`showModal()`):
 * focus stays inside, Escape and Cancel close it, and focus returns to the link that opened it.
 * The sign-in forms load it only when it is opened, so it adds nothing to the page's first load.
 * It is rendered in the frame's page (a portal), outside the sign-in form.
 */
export function ForgotPasswordDialog({
  kind,
  help,
  initialEmail,
  words,
  form,
  onClose,
}: {
  kind: AccountKind;
  /** The line under the title, for the tab's kind of account. */
  help: string;
  /** What the sign-in field holds, when it is an email address. */
  initialEmail: string;
  words: ForgotWords;
  form: FormWords;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const helpId = useId();
  const alertRef = useRef<HTMLDivElement>(null);
  const doneRef = useRef<HTMLParagraphElement>(null);
  const { email, setEmail, setTouched, submitting, sent, error, emailRef, emailError, submit } =
    useForgotPassword(kind, form, initialEmail.includes("@") ? initialEmail.trim() : "");

  useEffect(() => {
    const dialog = ref.current;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (dialog !== null && !dialog.open) {
      if (typeof dialog.showModal === "function") dialog.showModal();
      else dialog.setAttribute("open", "");
      emailRef.current?.focus();
    }
    return () => opener?.focus();
  }, [emailRef]);

  useEffect(() => {
    if (error !== null) alertRef.current?.focus();
  }, [error]);
  useEffect(() => {
    if (sent) doneRef.current?.focus();
  }, [sent]);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // React passes a submit up its own tree, portal or not: keep it from the sign-in form.
    event.stopPropagation();
    void submit();
  }

  // In the frame's page (AuthFrame's `main`, which carries the tab's font), not inside the sign-in
  // form whose label opened it: one form in another is not valid HTML.
  return createPortal(
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={helpId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        // A click on the backdrop (the dialog element itself, outside its box) closes it.
        if (event.target === ref.current) onClose();
      }}
      className="me-overlay me-auth-dialog"
    >
      <div className="me-auth-dialog-head">
        <span aria-hidden="true" className="me-auth-dialog-icon">
          <KeyRound className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id={titleId} className="me-auth-dialog-title">
            {words.dialogTitle}
          </h2>
          <p id={helpId} className="me-auth-dialog-help">
            {help}
          </p>
        </div>
        <button type="button" onClick={onClose} aria-label={words.close} className="me-auth-dialog-close">
          <X aria-hidden="true" className="size-4" />
        </button>
      </div>

      {sent ? (
        <div className="space-y-4 p-6">
          <p
            ref={doneRef}
            tabIndex={-1}
            role="status"
            className="flex gap-3 rounded-xl border border-success-line bg-success-soft p-4 text-sm text-pretty text-slate-900"
          >
            <CircleCheck aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-success" />
            <span>{words.sent}</span>
          </p>
          <div className="me-auth-dialog-foot">
            <Button type="button" variant="primary" className="me-btn-dark" onClick={onClose}>
              {words.close}
            </Button>
          </div>
        </div>
      ) : (
        <form onSubmit={onSubmit} noValidate className="space-y-4 p-6">
          {error !== null && (
            <ErrorNotice
              id="forgot-dialog-error"
              ref={alertRef}
              error={error}
              {...(isRetryable(error) ? { onRetry: () => void submit() } : {})}
            />
          )}
          <SignInTextField
            id="forgot-dialog-email"
            label={words.emailAddress}
            email
            value={email}
            onChange={setEmail}
            onBlur={() => setTouched((t) => t || email.trim() !== "")}
            error={emailError}
            inputRef={emailRef}
            placeholder={kind === "staff" ? "you@clinic.example" : "you@example.com"}
          />
          <div className="me-auth-dialog-foot">
            <button type="button" onClick={onClose} className="me-auth-dialog-cancel">
              {words.cancel}
            </button>
            <Button type="submit" variant="primary" className="me-btn-dark" loading={submitting}>
              {submitting ? words.sending : words.sendLink}
            </Button>
          </div>
        </form>
      )}
    </dialog>,
    document.querySelector(".me-auth-page") ?? document.body,
  );
}
