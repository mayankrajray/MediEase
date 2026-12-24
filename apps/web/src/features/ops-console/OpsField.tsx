"use client";

import { type HTMLInputTypeAttribute } from "react";

import { cx } from "@/components/ui/cx";

/**
 * M10-P2c (issue #102): the ops console's text field, as mediease_ops_redesign.html draws it: a
 * 14 px semibold label with a teal star when required, a 38 px input with a placeholder, and the
 * hint in 12 px grey under it. An error replaces nothing: it shows under the field in red, is
 * announced, and marks the input invalid, as the shared TextField does.
 */
export function OpsField({
  id,
  label,
  value,
  onChange,
  required = false,
  placeholder,
  hint,
  error,
  type = "text",
  inputMode,
  maxLength,
  uppercase = false,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  placeholder?: string;
  hint?: string;
  error?: string | undefined;
  type?: HTMLInputTypeAttribute;
  inputMode?: "text" | "numeric" | "tel" | "email";
  maxLength?: number;
  uppercase?: boolean;
}) {
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const described = [error ? errorId : null, hint ? hintId : null].filter(Boolean).join(" ") || undefined;
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-semibold text-slate-900">
        {label}
        {required && (
          <>
            {" "}
            <span aria-hidden="true" className="text-brand-700">
              *
            </span>
            <span className="sr-only">(required)</span>
          </>
        )}
      </label>
      <input
        id={id}
        type={type}
        value={value}
        required={required}
        placeholder={placeholder}
        maxLength={maxLength}
        inputMode={inputMode}
        aria-invalid={error ? true : undefined}
        aria-describedby={described}
        onChange={(event) => onChange(event.target.value)}
        className={cx(
          "w-full rounded-lg border bg-surface px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand-700 focus:outline-none focus:ring-2 focus:ring-brand-700/20",
          error ? "border-danger" : "border-slate-300",
          uppercase && "uppercase",
        )}
      />
      {error && (
        <p id={errorId} role="alert" className="mt-1 text-xs font-semibold text-danger">
          {error}
        </p>
      )}
      {hint && (
        <p id={hintId} className="mt-1 text-xs text-slate-500">
          {hint}
        </p>
      )}
    </div>
  );
}
