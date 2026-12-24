"use client";

import { useState, type ReactNode, type Ref } from "react";

import { ERROR } from "@/components/ui/Field";

/**
 * The sign-in page's two fields (M10-P3, mediease_unified_signin_redesign.html; staff and patient
 * tabs): a 44 px field with 12 px corners, a 14 px semibold label with room beside it for
 * "Forgot password?", a teal focus ring, and the password's show/hide as an eye inside the field. They keep the shared fields' wiring (components/ui/Field.tsx): the label,
 * the error under the field linked by `aria-describedby`, `aria-invalid`, and a show/hide button
 * named in words ("Show password" / "Hide password", visually hidden) with `aria-pressed`. They
 * live here, not in Field.tsx, so the patient pages, which share Field, do not carry them
 * (NFR-02); their styles are in components/ui/auth-frame.css, loaded by the sign-in frame only.
 */

interface Common {
  readonly id: string;
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly onBlur?: () => void;
  readonly error?: string | undefined;
  /** Another description, such as the form's own error notice. */
  readonly describedBy?: string | undefined;
  readonly inputRef?: Ref<HTMLInputElement>;
  readonly placeholder?: string;
  /** M10-P3: beside the label at the right (the password's "Forgot password?"). */
  readonly labelAside?: ReactNode;
}

function describedBy(id: string, error: string | undefined, extra: string | undefined): string | undefined {
  const parts = [error !== undefined ? `${id}-error` : undefined, extra].filter(Boolean);
  return parts.length === 0 ? undefined : parts.join(" ");
}

function Shell({
  id,
  label,
  error,
  aside,
  children,
}: {
  id: string;
  label: string;
  error: string | undefined;
  aside: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={id} className="me-signin-label">
          {label}
        </label>
        {aside}
      </div>
      {children}
      {error !== undefined && (
        <p id={`${id}-error`} className={ERROR}>
          <span aria-hidden="true" className="mt-0.5 grid size-4 shrink-0 place-items-center rounded-full bg-danger-fill text-[0.625rem] font-bold text-white">
            !
          </span>
          {error}
        </p>
      )}
    </div>
  );
}

export function SignInTextField({
  id,
  label,
  value,
  onChange,
  onBlur,
  error,
  describedBy: extra,
  inputRef,
  placeholder,
  labelAside,
  email = false,
}: Common & {
  /** M10-P3: an email field (the patient tab): the email keyboard and autofill. */
  readonly email?: boolean;
}) {
  return (
    <Shell id={id} label={label} error={error} aside={labelAside}>
      <input
        id={id}
        name={id}
        ref={inputRef}
        type={email ? "email" : "text"}
        {...(email ? { inputMode: "email" as const } : {})}
        value={value}
        required
        autoComplete={email ? "email" : "username"}
        autoCapitalize="none"
        spellCheck={false}
        placeholder={placeholder}
        aria-invalid={error !== undefined ? true : undefined}
        aria-describedby={describedBy(id, error, extra)}
        onChange={(event) => onChange(event.target.value)}
        onBlur={onBlur}
        className="me-signin-input"
      />
    </Shell>
  );
}

export function SignInPasswordField({
  id,
  label,
  value,
  onChange,
  onBlur,
  error,
  describedBy: extra,
  inputRef,
  placeholder,
  labelAside,
  invalid = false,
  showLabel = "Show password",
  hideLabel = "Hide password",
}: Common & {
  /** Marked invalid by a form-level error (a wrong password), whose words are elsewhere. */
  readonly invalid?: boolean;
  /** The show/hide button's words (the patient tab's language). */
  readonly showLabel?: string;
  readonly hideLabel?: string;
}) {
  const [shown, setShown] = useState(false);
  return (
    <Shell id={id} label={label} error={error} aside={labelAside}>
      <div className="relative">
        <input
          id={id}
          name={id}
          ref={inputRef}
          type={shown ? "text" : "password"}
          value={value}
          required
          autoComplete="current-password"
          autoCapitalize="none"
          spellCheck={false}
          placeholder={placeholder}
          aria-invalid={error !== undefined || invalid ? true : undefined}
          aria-describedby={describedBy(id, error, extra)}
          onChange={(event) => onChange(event.target.value)}
          onBlur={onBlur}
          className="me-signin-input me-signin-secret"
        />
        <button
          type="button"
          aria-pressed={shown}
          aria-controls={id}
          onClick={() => setShown((s) => !s)}
          className="me-signin-eye absolute inset-y-0 right-0 flex min-w-11 cursor-pointer items-center justify-center rounded-r-lg"
        >
          <span className="sr-only">{shown ? hideLabel : showLabel}</span>
          <svg aria-hidden="true" focusable="false" className="size-4" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24">
            <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" />
            {shown ? <path d="M4 4l16 16" /> : <circle cx="12" cy="12" r="3" />}
          </svg>
        </button>
      </div>
    </Shell>
  );
}
