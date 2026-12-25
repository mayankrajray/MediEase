"use client";

import { ProfileCard } from "@/features/shell/ProfileCard";

/**
 * M10-P2c (issue #102): the foot of the ops sidebar, as the mockup draws it: the shared profile
 * card (`features/shell/ProfileCard.tsx`) with the ops role line (decision D2) and when the
 * figures were made.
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

export { initials } from "@/features/shell/ProfileCard";

export function OpsProfile({ name, roles, updated }: { name: string; roles: readonly string[]; updated: string | null }) {
  return <ProfileCard name={name} role={opsRoleLine(roles)} note={updated === null ? null : `Updated ${updated}`} />;
}
