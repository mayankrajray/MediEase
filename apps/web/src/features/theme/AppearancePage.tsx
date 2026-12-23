"use client";

import { Monitor, Moon, Sun, type LucideIcon } from "lucide-react";

import { cx } from "@/components/ui/cx";
import { PageHeader } from "@/components/ui/PageHeader";
import { setThemePref, type ThemePref } from "@/lib/theme/theme";

import { useThemePref } from "./useTheme";

const CHOICES: readonly { value: ThemePref; label: string; hint: string; icon: LucideIcon }[] = [
  { value: "light", label: "Light", hint: "Light backgrounds, dark text.", icon: Sun },
  { value: "dark", label: "Dark", hint: "Dark backgrounds, easier on the eyes in a dim room.", icon: Moon },
  { value: "system", label: "System", hint: "Follow this device's light or dark setting.", icon: Monitor },
];

/**
 * M10-P2a (issue #98; mediease_dark_mode_design.md §2): Light, Dark or System, for every role
 * and in the ops console. The choice belongs to this device (it is stored in the browser), and
 * the header's sun and moon button changes the same setting.
 */
export function AppearancePage() {
  const pref = useThemePref();

  return (
    <div className="max-w-3xl space-y-6">
      <PageHeader
        title="Appearance"
        description="How MediEase looks on this device. Printed prescriptions, bills and receipts are always light."
      />
      <fieldset>
        <legend className="sr-only">Theme</legend>
        <div className="grid gap-3 sm:grid-cols-3">
          {CHOICES.map(({ value, label, hint, icon: Icon }) => {
            const checked = pref === value;
            return (
              <label
                key={value}
                className={cx(
                  "relative flex cursor-pointer flex-col gap-2 rounded-xl border bg-surface p-4 shadow-card transition-colors duration-200 ease-brand has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand-700",
                  checked ? "border-brand-200 bg-brand-50 ring-1 ring-brand-200" : "border-line hover:border-slate-300",
                )}
              >
                <input
                  type="radio"
                  name="theme"
                  value={value}
                  checked={checked}
                  onChange={() => setThemePref(value)}
                  className="absolute inset-0 size-full cursor-pointer opacity-0"
                />
                <span className="flex items-center gap-2">
                  <Icon aria-hidden="true" className={cx("size-5", checked ? "text-brand-800" : "text-slate-600")} />
                  <span className="font-semibold text-slate-900">{label}</span>
                </span>
                <span className="text-sm text-slate-700">{hint}</span>
              </label>
            );
          })}
        </div>
      </fieldset>
      <p className="text-sm text-slate-700">
        Saved in this browser only. On another computer or phone, choose again there.
      </p>
    </div>
  );
}
