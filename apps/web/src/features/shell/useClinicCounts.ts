"use client";

/**
 * The sidebar's badges (M10-P5a): `GET /api/v1/clinic/counts`, asked again when the page changes
 * (answering a request and moving on updates it) and every 30 s with its ETag, so an unchanged
 * answer is a bodiless 304. A failure keeps the last numbers, or shows none.
 */

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

import { useSession } from "@/features/auth/SessionProvider";
import { apiGetConditional, type GetResponse } from "@/lib/api/client";
import { startPolling } from "@/lib/api/poll";
import { withSessionRefresh } from "@/lib/auth/refresh";

export type ClinicCounts = GetResponse<"/api/v1/clinic/counts">;

export const COUNTS_INTERVAL_MS = 30_000;

export function useClinicCounts(enabled: boolean, view?: "doctor"): ClinicCounts | undefined {
  const { clinic } = useSession();
  const clinicId = clinic.kind === "active" && clinic.sendClinicHeader ? clinic.membership.clinic_id : undefined;
  const pathname = usePathname();
  const key = `${clinicId ?? ""}:${view ?? ""}`;
  const [state, setState] = useState<{ readonly key: string; readonly counts: ClinicCounts | undefined }>({
    key,
    counts: undefined,
  });

  useEffect(() => {
    if (!enabled) return;
    return startPolling<ClinicCounts>({
      intervalMs: COUNTS_INTERVAL_MS,
      load: (etag, signal) =>
        withSessionRefresh(() =>
          apiGetConditional("/api/v1/clinic/counts", etag, {
            ...(clinicId === undefined ? {} : { clinicId }),
            ...(view === undefined ? {} : { query: { view } }),
            signal,
          }),
        ),
      onData: (counts) => setState({ key, counts }),
      onError: () => undefined,
    });
  }, [enabled, key, clinicId, view, pathname]);

  // Another clinic's (or workspace's) numbers are never shown under this one.
  return enabled && state.key === key ? state.counts : undefined;
}

/** "₹850", "₹4k", "₹12k", "₹1.2L": the Dues badge, rounded as the mockup draws it. */
export function shortRupees(paise: number): string {
  const rupees = Math.round(paise / 100);
  if (rupees >= 100_000) return `₹${trim(rupees / 100_000)}L`;
  if (rupees >= 1_000) return `₹${trim(rupees / 1_000)}k`;
  return `₹${rupees}`;
}

function trim(value: number): string {
  return value >= 10 ? String(Math.round(value)) : String(Math.round(value * 10) / 10);
}
