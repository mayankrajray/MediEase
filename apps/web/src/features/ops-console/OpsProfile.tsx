"use client";

import { LogOut } from "lucide-react";
import { useState } from "react";

import { useSession } from "@/features/auth/SessionProvider";

/**
 * M10-P2c (issue #102): the foot of the ops sidebar, as the mockup draws it: the initials, the
 * name, the ops role line (decision D2), a full-width Sign out, and when the figures were made.
 *
 * Collapsed (P2b's rail), `sidebar.css` keeps only the initials and a Sign out icon; both name
 * themselves in the rail's bubble (`data-label`). The name and role stay in the page for screen
 * readers. Both Sign out buttons are always rendered and CSS shows one, so nothing flashes.
 */

const ROLE_NAMES: Readonly<Record<string, string>> = {
  OPS_ADMIN: "Ops admin",
  OPS_REVIEWER: "Reviewer",
};

/** "Ops admin", "Reviewer" or "Ops admin · Reviewer"; "Ops" for an account with neither. */
export function opsRoleLine(roles: readonly string[]): string {
  const named = roles.map((role) => ROLE_NAMES[role]).filter((name): name is string => name !== undefined);
  return named.length > 0 ? named.join(" · ") : "Ops";
}

/** The first letters of the first two words: "MediEase Ops" is "MO". */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter((word) => word.length > 0);
  return (
    words
      .slice(0, 2)
      .map((word) => word.charAt(0).toUpperCase())
      .join("") || "?"
  );
}

export function OpsProfile({ name, roles, updated }: { name: string; roles: readonly string[]; updated: string | null }) {
  const { signOut } = useSession();
  const [pending, setPending] = useState(false);
  const role = opsRoleLine(roles);
  const leave = () => {
    setPending(true);
    void signOut();
  };

  return (
    <div className="ops-profile space-y-2.5">
      <div className="ops-profile-who flex items-center gap-2.5 px-2 py-1" data-label={`${name} · ${role}`}>
        <span
          aria-hidden="true"
          className="ops-profile-avatar flex size-8 shrink-0 items-center justify-center rounded-full bg-brand-100 text-xs font-bold text-brand-900"
        >
          {initials(name)}
        </span>
        <span className="ops-profile-text min-w-0">
          <span className="block truncate text-sm font-bold text-slate-900">{name}</span>
          <span className="block truncate text-[11px] text-slate-500">{role}</span>
        </span>
      </div>
      <div className="ops-profile-signout">
        <button
          type="button"
          disabled={pending}
          onClick={leave}
          className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm font-semibold text-slate-900 transition-colors hover:bg-surface-muted disabled:cursor-not-allowed disabled:text-slate-600"
        >
          <LogOut aria-hidden="true" className="size-4" />
          <span>{pending ? "Signing out…" : "Sign out"}</span>
        </button>
      </div>
      <button
        type="button"
        aria-label="Sign out"
        data-label="Sign out"
        disabled={pending}
        onClick={leave}
        className="sidebar-btn ops-profile-signout-icon"
      >
        <LogOut aria-hidden="true" className="size-4" />
      </button>
      {updated !== null && (
        <p className="ops-profile-updated flex items-center gap-1.5 px-2 pt-0.5 text-[11px] text-slate-500">
          <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-brand-700" />
          <span className="truncate">Updated {updated}</span>
        </p>
      )}
    </div>
  );
}
