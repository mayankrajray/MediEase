"use client";

import { LogOut } from "lucide-react";
import { useState } from "react";

import { useSession } from "@/features/auth/SessionProvider";

/**
 * The foot of the sidebar (M10-P2c for ops, M10-P5a for every clinic role): the initials, the
 * name, a role line ("Front desk · Sample Clinic", "Ops admin"), a full-width Sign out, and one
 * small line under it (when the ops figures were made; the clinic's date and time zone).
 *
 * Collapsed (P2b's rail), `sidebar.css` keeps only the initials and a Sign out icon; both name
 * themselves in the rail's bubble (`data-label`). The name and role stay in the page for screen
 * readers. Both Sign out buttons are always rendered and CSS shows one, so nothing flashes.
 * Styled in `sidebar.css` (plain classes): the shell's sheet, which patient pages never load.
 */
export function ProfileCard({ name, role, note }: { name: string; role: string; note: string | null }) {
  const { signOut } = useSession();
  const [pending, setPending] = useState(false);
  const leave = () => {
    setPending(true);
    void signOut();
  };

  return (
    <div className="profile">
      <div className="profile-who" data-label={`${name} · ${role}`}>
        <span
          aria-hidden="true"
          className="profile-avatar"
        >
          {initials(name)}
        </span>
        <span className="profile-text">
          <span className="profile-name">{name}</span>
          <span className="profile-role">{role}</span>
        </span>
      </div>
      <div className="profile-signout">
        <button
          type="button"
          disabled={pending}
          onClick={leave}
          className="profile-signout-button"
        >
          <LogOut aria-hidden="true" className="profile-icon" />
          <span>{pending ? "Signing out…" : "Sign out"}</span>
        </button>
      </div>
      <button
        type="button"
        aria-label="Sign out"
        data-label="Sign out"
        disabled={pending}
        onClick={leave}
        className="sidebar-btn profile-signout-icon"
      >
        <LogOut aria-hidden="true" className="profile-icon" />
      </button>
      {note !== null && (
        <p className="profile-note">
          <span aria-hidden="true" className="profile-dot" />
          <span className="profile-note-text">{note}</span>
        </p>
      )}
    </div>
  );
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
