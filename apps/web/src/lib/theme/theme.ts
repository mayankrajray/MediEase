/**
 * M10-P2a (issue #98; DESIGN.md §1a): the light / dark preference of this device.
 *
 * The choice is kept in `localStorage` under `mediease-theme-pref` (mediease_dark_mode_design.md
 * §2), never on the server: it is a device setting, like the browser's own. "system" follows the
 * device's `prefers-color-scheme` and is the default. Dark applies the `dark` class to `<html>`,
 * which redefines the colour tokens in `globals.css`.
 *
 * Only the clinic and ops screens are dark-ready (they render `ThemeScript` and `ThemeSync`). The
 * landing, sign-in, apply and patient pages stay light until their own phases.
 */

export const THEME_KEY = "mediease-theme-pref";
export const THEME_PREFS = ["light", "dark", "system"] as const;
export type ThemePref = (typeof THEME_PREFS)[number];

const DARK_QUERY = "(prefers-color-scheme: dark)";

export function isThemePref(value: unknown): value is ThemePref {
  return typeof value === "string" && (THEME_PREFS as readonly string[]).includes(value);
}

/** The stored preference, or "system" when there is none (or storage is blocked). */
export function readThemePref(): ThemePref {
  try {
    const stored = window.localStorage.getItem(THEME_KEY);
    return isThemePref(stored) ? stored : "system";
  } catch {
    return "system";
  }
}

/** Whether the device asks for dark; false where the browser cannot say (or in tests). */
export function systemPrefersDark(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window.matchMedia(DARK_QUERY).matches
    : false;
}

export function resolveDark(pref: ThemePref, prefersDark: boolean): boolean {
  return pref === "dark" || (pref === "system" && prefersDark);
}

/** Puts the `dark` class on `<html>` or takes it off. */
export function applyDark(dark: boolean): void {
  document.documentElement.classList.toggle("dark", dark);
}

// The toggle, the Appearance page and ThemeSync re-read the preference when it changes here.
const listeners = new Set<() => void>();

export function setThemePref(pref: ThemePref): void {
  try {
    window.localStorage.setItem(THEME_KEY, pref);
  } catch {
    // Storage blocked (private mode): the choice lasts for this page only.
  }
  applyDark(resolveDark(pref, systemPrefersDark()));
  for (const listener of listeners) listener();
}

/** For `useSyncExternalStore`: this tab's changes and other tabs' (the `storage` event). */
export function subscribeThemePref(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === THEME_KEY) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

/** For `useSyncExternalStore`: the device switching between light and dark. */
export function subscribeSystemDark(listener: () => void): () => void {
  if (typeof window.matchMedia !== "function") return () => {};
  const query = window.matchMedia(DARK_QUERY);
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
}

/**
 * Runs as the page is parsed, before the screen content paints, so a dark-mode user never sees a
 * white flash (mediease_dark_mode_design.md §4). It mirrors `readThemePref` and `resolveDark`; keep the three
 * in step. Rendered with the response's CSP nonce by `ThemeScript`.
 */
export const THEME_SCRIPT = `(function(){try{var p=localStorage.getItem("${THEME_KEY}");if(p!=="light"&&p!=="dark")p="system";if(p==="dark"||(p==="system"&&window.matchMedia&&window.matchMedia("${DARK_QUERY}").matches))document.documentElement.classList.add("dark")}catch(e){}})();`;
