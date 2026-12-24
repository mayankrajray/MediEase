import { PORTAL_LANGUAGE_COOKIE, type PortalLanguage } from "@/lib/i18n/portal";

const YEAR_SECONDS = 365 * 24 * 60 * 60;

/**
 * Remembers the signed-out pages' language in `me_pt_lang` (spec R21); not a secret. M10-P3: in
 * a module of its own, so the portal's shell, which every portal page loads, does not also load
 * the sign-in pages' language switch and its icon (NFR-02).
 */
export function rememberPortalLanguage(language: PortalLanguage): void {
  document.cookie = `${PORTAL_LANGUAGE_COOKIE}=${language}; path=/; max-age=${YEAR_SECONDS}; samesite=lax`;
}
