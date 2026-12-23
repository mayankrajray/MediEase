"use client";

import { useEffect } from "react";

import {
  applyDark,
  readThemePref,
  resolveDark,
  subscribeSystemDark,
  subscribeThemePref,
  systemPrefersDark,
} from "@/lib/theme/theme";

/**
 * M10-P2a (issue #98): keeps `<html class="dark">` in step on the clinic and ops screens, after
 * `ThemeScript` set it for the first paint: when the preference changes (here or in another tab),
 * when the device switches with "System", and on client-side navigation into these screens.
 * Leaving them (to the landing, sign-in or patient pages, which are not dark-ready yet) takes the
 * class off again.
 *
 * It reads the real preference in an effect rather than through `useThemePref`, whose first
 * render uses the server's "system" value and would take the class off for a frame.
 */
export function ThemeSync() {
  useEffect(() => {
    const sync = () => applyDark(resolveDark(readThemePref(), systemPrefersDark()));
    sync();
    const stopPref = subscribeThemePref(sync);
    const stopSystem = subscribeSystemDark(sync);
    return () => {
      stopPref();
      stopSystem();
      applyDark(false);
    };
  }, []);

  return null;
}
