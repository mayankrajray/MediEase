import { cookies } from "next/headers";
import type { ReactNode } from "react";

import { WIDE_BRAND_FONT } from "@/app/fonts-wide";
import { AuthFrame } from "@/components/ui/AuthFrame";
import { WithoutErrorRef } from "@/features/auth/ErrorNotice";
import { LanguageCookieSwitch } from "@/features/portal/LanguageCookieSwitch";
import { RegisterServiceWorker } from "@/features/pwa/RegisterServiceWorker";
import { PWA_METADATA, PWA_VIEWPORT } from "@/lib/pwa/manifest";
import { PORTAL_LANGUAGE_COOKIE, parsePortalLanguage } from "@/lib/i18n/portal";

// M7e-E1: the installable app's manifest link and iPhone tags (src/lib/pwa/manifest.ts).
export const metadata = PWA_METADATA;
export const viewport = PWA_VIEWPORT;

/**
 * The portal's signed-out frame (M6a-P3; M6b-P2 decision 1A), in the language of the `me_pt_lang`
 * cookie, with its switch. No staff `SessionProvider` here (ADR-0015).
 *
 * M10-P3 (issue #104): the same card as staff sign-in (AuthFrame), with the language switch above
 * it. It also renders the sign-in page's patient tab, `/sign-in?role=patient` (src/proxy.ts). The
 * brand font is used from 768 px only and never preloaded (src/app/fonts-wide.ts), so a phone
 * keeps the system font and the 300 KB budget (NFR-02).
 */
export default async function PortalAuthLayout({ children }: Readonly<{ children: ReactNode }>) {
  const language = parsePortalLanguage((await cookies()).get(PORTAL_LANGUAGE_COOKIE)?.value);
  return (
    <>
      <AuthFrame
        language={language}
        corner={<LanguageCookieSwitch language={language} />}
        className={`${WIDE_BRAND_FONT} me-auth-wide-font`}
      >
        <WithoutErrorRef>{children}</WithoutErrorRef>
      </AuthFrame>
      <RegisterServiceWorker />
    </>
  );
}
