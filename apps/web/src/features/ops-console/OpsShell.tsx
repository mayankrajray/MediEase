"use client";

import { Activity, Building2, Inbox, MessageSquareText, Plus, Search, SunMoon } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useId, type ReactNode } from "react";

import { Emblem } from "@/components/ui/Logo";
import { TODAY_PATH } from "@/features/auth/landing";
import { useSession } from "@/features/auth/SessionProvider";
import { displayName, Shell, type ShellLink } from "@/features/shell/Shell";

import { OpsDataProvider, updatedLabel, useOpsData } from "./OpsData";
import { OpsProfile } from "./OpsProfile";
import { OpsToastProvider } from "./ui";

type OpsRole = "OPS_ADMIN" | "OPS_REVIEWER";

const HOME = "/ops";
const CREATE_CLINIC_PATH = "/ops/clinics/new";

/**
 * The ops console frame (platform staff only, spec R10) on the shared `Shell` (M6-P2 decision
 * 7A). Clinic staff who land here are sent to Today (M6-P1).
 *
 * M10-P2c (issue #102): built to mediease_ops_redesign.html: the teal emblem tile, nav groups
 * *Clinics* and *Telemetry* with count badges (and *Settings*, decision D1), the profile foot with
 * when the figures were made, and a header with "MediEase Platform", the clinic search and
 * *Create clinic* (OPS_ADMIN, decision D3). Its look is `ops-frame` in ops.css.
 */
export function OpsShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const { identity } = useSession();
  const allowed = identity.user.is_platform_ops;

  useEffect(() => {
    if (!allowed) router.replace(TODAY_PATH);
  }, [allowed, router]);

  if (!allowed) {
    return null;
  }

  return (
    <OpsDataProvider roles={identity.user.ops_roles}>
      <OpsToastProvider>
        <OpsFrame>{children}</OpsFrame>
      </OpsToastProvider>
    </OpsDataProvider>
  );
}

function OpsFrame({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { identity } = useSession();
  const { isAdmin, clinics, usage, waiting } = useOpsData();
  const roles: readonly string[] = identity.user.ops_roles;
  const name = displayName(identity.user.full_name);

  const links: (ShellLink & { readonly role: OpsRole | null })[] = [
    {
      href: HOME,
      label: "Clinics",
      exact: true,
      role: null,
      icon: Building2,
      group: "Clinics",
      ...(clinics.status === "ready" ? { badge: clinics.data.length, badgeLabel: "clinics" } : {}),
    },
    {
      href: "/ops/applications",
      label: "Applications",
      role: "OPS_REVIEWER",
      icon: Inbox,
      group: "Clinics",
      ...(waiting.status === "ready" ? { badge: waiting.data.length, badgeLabel: "waiting" } : {}),
    },
    // M9-P4 (FR-OPS-03): each clinic's activity in counts.
    { href: "/ops/usage", label: "Clinic usage", role: "OPS_ADMIN", icon: Activity, group: "Telemetry" },
    { href: "/ops/messaging-costs", label: "Messaging costs", role: "OPS_ADMIN", icon: MessageSquareText, group: "Telemetry" },
    // M10-P2a (issue #98): light, dark or the device's setting.
    { href: "/ops/appearance", label: "Appearance", role: null, icon: SunMoon, group: "Settings" },
  ];
  const shown = links.filter((link) => link.role === null || roles.includes(link.role));
  const updated = usage.status === "ready" ? updatedLabel(usage.data.generated_at) : null;

  return (
    <Shell
      frameClass="ops-frame"
      navLabel="Ops"
      links={shown}
      person={identity.user.full_name}
      brand={<EmblemTile />}
      identity={
        <span className="flex min-w-0 items-center gap-2.5">
          <span className="hidden truncate text-sm font-bold text-slate-900 sm:inline">MediEase Platform</span>
          <span className="hidden shrink-0 items-center rounded-full border border-brand-200 bg-brand-50 px-2 py-0.5 text-xs font-semibold text-brand-900 sm:inline-flex">
            Ops console
          </span>
        </span>
      }
      {...(isAdmin ? { tools: <ClinicSearch /> } : {})}
      {...(isAdmin && pathname !== CREATE_CLINIC_PATH
        ? {
            actions: (
              <Link
                href={CREATE_CLINIC_PATH}
                // On a phone the header has room for the icon only; the name stays for screen readers.
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-primary px-2.5 py-2 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-primary-hover sm:px-3.5"
              >
                <Plus aria-hidden="true" className="size-4" />
                <span className="sr-only sm:not-sr-only">Create clinic</span>
              </Link>
            ),
          }
        : {})}
      footer={<OpsProfile name={name} roles={roles} updated={updated} />}
    >
      {children}
    </Shell>
  );
}

/** The sidebar's brand: the emblem on a teal tile and the name, as drawn; it leads home. */
function EmblemTile() {
  return (
    <Link href={HOME} className="group flex min-w-0 items-center gap-2.5">
      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary shadow-sm transition-colors group-hover:bg-primary-hover">
        <Emblem tone="onDark" className="size-5" />
      </span>
      <span className="truncate text-[17px] font-extrabold tracking-tight text-slate-900">MediEase</span>
    </Link>
  );
}

/**
 * "Jump to clinic by name or slug": filters the Clinics screen as you type; from another screen it
 * opens Clinics with what you typed.
 */
function ClinicSearch() {
  const id = useId();
  const router = useRouter();
  const pathname = usePathname();
  const { query, setQuery } = useOpsData();
  return (
    <div className="mx-3 hidden w-full max-w-md md:flex">
      <div className="relative w-full">
        <label htmlFor={id} className="sr-only">
          Jump to clinic
        </label>
        <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-500" />
        <input
          id={id}
          type="search"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            if (pathname !== HOME) router.push(HOME);
          }}
          placeholder="Jump to clinic by name or slug..."
          className="w-full rounded-lg border border-line bg-surface-muted/80 py-1.5 pl-9 pr-3 text-sm text-slate-900 transition-all placeholder:text-slate-500 focus:border-brand-700 focus:bg-surface focus:outline-none focus:ring-2 focus:ring-brand-700/25"
        />
      </div>
    </div>
  );
}
