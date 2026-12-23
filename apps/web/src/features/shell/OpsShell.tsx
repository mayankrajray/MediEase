"use client";

import { Activity, Building2, ClipboardCheck, MessageSquare, Plus, SunMoon } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";

import { buttonClasses } from "@/components/ui/Button";
import { TODAY_PATH } from "@/features/auth/landing";
import { useSession } from "@/features/auth/SessionProvider";

import { OpsProfile } from "./OpsProfile";
import { displayName, RolePill, Shell, type ShellLink } from "./Shell";

type OpsRole = "OPS_ADMIN" | "OPS_REVIEWER";

const CREATE_CLINIC_PATH = "/ops/clinics/new";

// M6c-P2 (decision M3): each link for the ops role that can open it.
// M10-P2c (issue #102): grouped as Clinics, Telemetry and Settings (decision D1); the console's
// home is the clinics list, so its link says "Clinics".
const OPS_LINKS: readonly (ShellLink & { readonly role: OpsRole | null })[] = [
  { href: "/ops", label: "Clinics", exact: true, role: null, icon: Building2, group: "Clinics" },
  { href: "/ops/applications", label: "Applications", role: "OPS_REVIEWER", icon: ClipboardCheck, group: "Clinics" },
  // M9-P4 (FR-OPS-03): each clinic's activity in counts.
  { href: "/ops/usage", label: "Clinic usage", role: "OPS_ADMIN", icon: Activity, group: "Telemetry" },
  { href: "/ops/messaging-costs", label: "Messaging costs", role: "OPS_ADMIN", icon: MessageSquare, group: "Telemetry" },
  // M10-P2a (issue #98): light, dark or the device's setting.
  { href: "/ops/appearance", label: "Appearance", role: null, icon: SunMoon, group: "Settings" },
];

/**
 * The ops console frame (platform staff only, spec R10) on the shared `Shell` (M6-P2 decision
 * 7A). Clinic staff who land here are sent to Today (M6-P1). The screens are the clinics list,
 * the Create clinic wizard (M1-P7), the monthly messaging costs (M5-P6) and the review of
 * clinic applications (M6c-P2).
 *
 * M10-P2c (issue #102): the nav is grouped, the sidebar's foot says who is signed in (OpsProfile),
 * and an ops admin has Create clinic in the header (decision D3).
 */
export function OpsShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { identity } = useSession();
  const allowed = identity.user.is_platform_ops;
  const roles: readonly string[] = identity.user.ops_roles;
  const links = OPS_LINKS.filter((link) => link.role === null || roles.includes(link.role));
  const canCreate = roles.includes("OPS_ADMIN") && pathname !== CREATE_CLINIC_PATH;

  useEffect(() => {
    if (!allowed) router.replace(TODAY_PATH);
  }, [allowed, router]);

  if (!allowed) {
    return null;
  }

  return (
    <Shell
      navLabel="Ops"
      links={links}
      person={identity.user.full_name}
      identity={<RolePill>Ops console</RolePill>}
      footer={<OpsProfile name={displayName(identity.user.full_name)} roles={roles} />}
      {...(canCreate
        ? {
            tools: (
              <div className="ops-tools">
                <Link href={CREATE_CLINIC_PATH} className={buttonClasses("primary", "sm")}>
                  <Plus aria-hidden="true" className="size-4" />
                  Create clinic
                </Link>
              </div>
            ),
          }
        : {})}
    >
      {children}
    </Shell>
  );
}
