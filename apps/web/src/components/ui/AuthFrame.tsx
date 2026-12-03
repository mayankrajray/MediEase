import Link from "next/link";
import type { ReactNode } from "react";

import { AuthHighlights } from "./AuthHighlights";
import { Logo } from "./Logo";
import "./auth-frame.css";

/**
 * The frame of the screens before the workspace (M6-P2, decision 8A): sign-in, accepting an
 * invitation, choosing a clinic, resetting a password. It is the page's `main`. M7c-P7 (M2): the
 * logo links back to the MediEase home page (a way back from every page).
 *
 * The developer's design (29 Nov 2026): one rounded card on a soft sage page. From tablet width
 * the left half is a mint panel with a doctor and a patient at a desk, and highlights to move
 * between (AuthHighlights); the right half has the MediEase logo over the form. On a phone the
 * drawing would push the form down, so the card is the logo and the form only. The frame's
 * one-off values live in `auth-frame.css`, which only these pages load (NFR-02).
 */
export function AuthFrame({ children }: { children: ReactNode }) {
  return (
    <main className="me-auth-page flex min-h-screen w-full items-center justify-center p-4 sm:p-6">
      <div className="me-auth-card grid w-full overflow-hidden md:grid-cols-2">
        <div className="me-auth-art relative select-none flex-col items-center justify-center text-center">
          {/* A static, decorative drawing; next/image has nothing to optimise in an SVG. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/sign-in-care.svg" alt="" width={420} height={340} className="mb-5 h-auto w-full" />
          <AuthHighlights />
        </div>

        <div className="me-auth-form flex flex-col items-center justify-center py-6">
          <Link href="/" className="rounded-lg p-1">
            <Logo size="md" />
          </Link>
          <div className="me-auth-body w-full">{children}</div>
        </div>
      </div>
    </main>
  );
}
