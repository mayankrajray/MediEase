import Link from "next/link";
import type { ReactNode } from "react";

import { AuthHighlights } from "./AuthHighlights";
import { Logo } from "./Logo";

/**
 * The frame of the screens before the workspace (M6-P2, decision 8A): sign-in, accepting an
 * invitation, choosing a clinic, resetting a password. It is the page's `main`. M7c-P7 (M2): the
 * logo links back to the MediEase home page (a way back from every page).
 *
 * The developer's design (29 Nov 2026): one rounded card on a soft sage page. From tablet width
 * the left half is a mint panel with a doctor and a patient at a desk, and highlights to move
 * between (AuthHighlights); the right half has the MediEase logo over the form. On a phone the
 * drawing would push the form down, so the card is the logo and the form only.
 */
export function AuthFrame({ children }: { children: ReactNode }) {
  return (
    <main className="flex min-h-screen w-full items-center justify-center bg-linear-135 from-[#d5e8dc] via-[#e4f1e9] to-[#d3e7db] p-4 text-[#1e293b] sm:p-6 md:p-10">
      <div className="grid w-full max-w-[1000px] grid-cols-1 overflow-hidden rounded-[24px] border border-white/60 bg-[#fcfdfc] shadow-[0_24px_60px_-15px_rgba(30,41,59,0.09)] md:grid-cols-2">
        <div className="relative hidden select-none flex-col items-center justify-center bg-[#e6f9ed] px-10 py-12 text-center md:flex">
          {/* A static, decorative drawing; next/image has nothing to optimise in an SVG. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/sign-in-care.svg" alt="" width={420} height={340} className="mb-5 h-auto w-full max-w-[340px]" />
          <AuthHighlights />
        </div>

        <div className="flex flex-col items-center justify-center bg-[#fcfdfc] py-6 sm:py-10">
          <Link href="/" className="rounded-lg p-1">
            <Logo size="md" />
          </Link>
          <div className="w-full max-w-[424px]">{children}</div>
        </div>
      </div>
    </main>
  );
}
