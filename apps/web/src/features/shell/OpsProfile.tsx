"use client";

import { LogOut } from "lucide-react";
import { useState } from "react";

import { useSession } from "@/features/auth/SessionProvider";

import { SignOutButton } from "./SignOutButton";

/**
 * M10-P2c (issue #102): who is signed in to the ops console, at the foot of the sidebar: the
 * initials, the name, the ops role line (decision D2) and Sign out.
 *
 * Collapsed (P2b's rail), `sidebar.css` keeps only the initials and a Sign out icon; both name
 * themselves in the rail's bubble (`data-label`, RailTooltip.tsx). The name and role stay in the
 * page for screen readers. Both Sign out buttons are always rendered and CSS shows one, so the
 * markup is the same on the server and the client and nothing flashes.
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

export function OpsProfile({ name, roles }: { name: string; roles: readonly string[] }) {
  const role = opsRoleLine(roles);
  return (
    <div className="ops-profile">
      <div className="ops-profile-who" data-label={`${name} · ${role}`}>
        <span aria-hidden="true" className="ops-profile-avatar">
          {initials(name)}
        </span>
        <span className="ops-profile-text">
          <span className="ops-profile-name">{name}</span>
          <span className="ops-profile-role">{role}</span>
        </span>
      </div>
      <div className="ops-profile-signout">
        <SignOutButton />
      </div>
      <SignOutIcon />
    </div>
  );
}

/** The collapsed rail's Sign out: an icon, named "Sign out" for screen readers and the bubble. */
function SignOutIcon() {
  const { signOut } = useSession();
  const [pending, setPending] = useState(false);
  return (
    <button
      type="button"
      aria-label="Sign out"
      data-label="Sign out"
      disabled={pending}
      onClick={() => {
        setPending(true);
        void signOut();
      }}
      className="sidebar-btn ops-profile-signout-icon"
    >
      <LogOut aria-hidden="true" className="size-4" />
    </button>
  );
}
