import Link from "next/link";
import type { ReactNode } from "react";

import type { PortalLanguage } from "@/lib/i18n/portal";

import { AuthHighlights } from "./AuthHighlights";
import { Logo } from "./Logo";
import "./auth-frame.css";

/**
 * The frame of the screens before the workspace (M6-P2, decision 8A): sign-in, accepting an
 * invitation, choosing a clinic, resetting a password. It is the page's `main`. M7c-P7 (M2): the
 * logo links back to the MediEase home page (a way back from every page).
 *
 * M10-P3 (issue #104, mediease_unified_signin_redesign.html): one 960 px card on a mint page, for
 * staff and patients alike. From 768 px the left half is the highlights carousel
 * (AuthHighlights); the right half has the MediEase logo over the page's own content (on the
 * sign-in page: who it is for, the Clinic staff | Patient switch and the form). On a phone the
 * card is the logo and the form only. `corner` sits above the card's top right (the patient
 * pages' language switch); its row is kept on every page so switching tabs does not move the card.
 * The frame's one-off values live in `auth-frame.css`, which only these pages load (NFR-02).
 */
export function AuthFrame({
  children,
  language = "en",
  corner,
  className,
}: {
  children: ReactNode;
  /** The carousel's language (the patient pages follow `me_pt_lang`; staff pages are English). */
  language?: PortalLanguage;
  corner?: ReactNode;
  className?: string;
}) {
  return (
    <main lang={language} className={["me-auth-page flex min-h-screen w-full flex-col items-center justify-center", className].filter(Boolean).join(" ")}>
      <div className="me-auth-corner flex w-full items-center justify-end">{corner}</div>
      <div className="me-auth-card grid w-full overflow-hidden md:grid-cols-2">
        <div className="me-auth-art relative select-none">
          <AuthHighlights language={language} />
        </div>

        <div className="me-auth-form flex flex-col justify-center">
          <div className="me-auth-body mx-auto w-full">
            <div className="flex justify-center">
              <Link href="/" className="me-auth-logo rounded-lg p-1">
                <Logo size="md" />
              </Link>
            </div>
            {children}
          </div>
        </div>
      </div>
    </main>
  );
}
