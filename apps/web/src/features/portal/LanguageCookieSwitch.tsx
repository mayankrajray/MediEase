"use client";

import { Languages } from "lucide-react";
import { useRouter } from "next/navigation";

import { PORTAL_LANGUAGE_COOKIE, type PortalLanguage, portalStrings } from "@/lib/i18n/portal";

const YEAR_SECONDS = 365 * 24 * 60 * 60;

/** Remembers the signed-out pages' language in `me_pt_lang` (spec R21); not a secret. */
export function rememberPortalLanguage(language: PortalLanguage): void {
  document.cookie = `${PORTAL_LANGUAGE_COOKIE}=${language}; path=/; max-age=${YEAR_SECONDS}; samesite=lax`;
}

/**
 * The language switch of the patient sign-in pages (M6b-P2, decision 2A). M10-P3: the mockup's
 * pill above the card (`.me-lang-pill`, components/ui/auth-frame.css, loaded by that frame).
 */
export function LanguageCookieSwitch({ language }: Readonly<{ language: PortalLanguage }>) {
  const router = useRouter();
  const other: PortalLanguage = language === "hi" ? "en" : "hi";
  const s = portalStrings(language);
  return (
    <button
      type="button"
      lang={other}
      aria-label={s.switchLanguageLabel}
      onClick={() => {
        rememberPortalLanguage(other);
        router.refresh();
      }}
      className="me-lang-pill"
    >
      <Languages aria-hidden="true" className="size-3.5" />
      {s.switchLanguage}
    </button>
  );
}
