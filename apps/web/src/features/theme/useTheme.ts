"use client";

import { useSyncExternalStore } from "react";

import {
  readThemePref,
  resolveDark,
  subscribeSystemDark,
  subscribeThemePref,
  systemPrefersDark,
  type ThemePref,
} from "@/lib/theme/theme";

/** M10-P2a: this device's preference; "system" while rendering on the server. */
export function useThemePref(): ThemePref {
  return useSyncExternalStore(subscribeThemePref, readThemePref, () => "system");
}

/** Whether the screen is dark now: the preference, and the device for "system". */
export function useIsDark(): boolean {
  const pref = useThemePref();
  const prefersDark = useSyncExternalStore(subscribeSystemDark, systemPrefersDark, () => false);
  return resolveDark(pref, prefersDark);
}
