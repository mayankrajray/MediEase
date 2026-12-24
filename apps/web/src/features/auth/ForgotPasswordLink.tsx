"use client";

import { useState } from "react";

import type { FormWords } from "@/lib/i18n/portal";
import type { ForgotDialogWords } from "@/lib/i18n/sign-in";

import { ForgotPasswordDialog } from "./ForgotPasswordDialog";
import type { AccountKind } from "./useForgotPassword";

/**
 * "Forgot password?" beside the sign-in page's Password label (M10-P3). A real link to the
 * forgot-password page, so it works before the page's script has run; once it has, a click opens
 * the dialog instead (ForgotPasswordDialog), with the sign-in field's email filled in. It is
 * imported, not lazy-loaded: a lazy import made Turbopack regroup the chunks every portal page
 * shares, and /portal/account went past 200 KB (NFR-02, 24 Dec 2026).
 */
export function ForgotPasswordLink({
  kind,
  href,
  label,
  email,
  words,
  form,
}: {
  kind: AccountKind;
  href: string;
  label: string;
  /** The sign-in field's value now. */
  email: string;
  words: ForgotDialogWords;
  form: FormWords;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <a
        href={href}
        aria-haspopup="dialog"
        onClick={(event) => {
          if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
          event.preventDefault();
          setOpen(true);
        }}
        className="me-signin-link me-signin-small"
      >
        {label}
      </a>
      {open && (
        <ForgotPasswordDialog
          kind={kind}
          initialEmail={email}
          words={words}
          form={form}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}
