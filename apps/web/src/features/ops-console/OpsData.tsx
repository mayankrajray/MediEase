"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

import { useSession } from "@/features/auth/SessionProvider";
import type { GetResponse } from "@/lib/api/client";
import { sessionGet } from "@/lib/auth/refresh";

/**
 * M10-P2c (issue #102): what the ops frame and the Clinics screen share, loaded once by the frame:
 * every clinic (OPS_ADMIN), the last four weeks of usage (OPS_ADMIN) and the applications waiting
 * (OPS_REVIEWER). Each request runs only for the role the API allows it to, so a reviewer never
 * sees a 403. Also the header's clinic search, which the Clinics screen filters by.
 */

export type OpsClinics = GetResponse<"/api/v1/ops/clinics">["items"];
export type OpsClinic = OpsClinics[number];
export type OpsUsage = GetResponse<"/api/v1/ops/clinic-usage">;
export type OpsApplications = GetResponse<"/api/v1/ops/applications">["items"];

export type Loaded<T> =
  | { readonly status: "idle" }
  | { readonly status: "loading" }
  | { readonly status: "ready"; readonly data: T }
  | { readonly status: "failed"; readonly error: unknown };

interface OpsData {
  readonly isAdmin: boolean;
  readonly isReviewer: boolean;
  readonly clinics: Loaded<OpsClinics>;
  readonly usage: Loaded<OpsUsage>;
  readonly waiting: Loaded<OpsApplications>;
  /** Loads every figure again (after a plan change, a suspension, an import, a new clinic). */
  readonly refresh: () => void;
  /** The header's "Jump to clinic" text. */
  readonly query: string;
  readonly setQuery: (query: string) => void;
}

const OpsDataContext = createContext<OpsData | null>(null);

export function useOpsData(): OpsData {
  const data = useContext(OpsDataContext);
  if (data === null) throw new Error("useOpsData outside OpsDataProvider");
  return data;
}

function useLoad<T>(enabled: boolean, attempt: number, load: () => Promise<T>): Loaded<T> {
  const { endSession } = useSession();
  const [state, setState] = useState<Loaded<T>>({ status: enabled ? "loading" : "idle" });
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    // A refresh keeps the figures on screen until the new ones arrive.
    load().then(
      (data) => {
        if (!cancelled) setState({ status: "ready", data });
      },
      (error: unknown) => {
        if (cancelled || endSession(error)) return;
        setState({ status: "failed", error });
      },
    );
    return () => {
      cancelled = true;
    };
    // `load` is a fresh closure each render; `attempt` is what asks for a new load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, attempt, endSession]);
  return state;
}

export function OpsDataProvider({ roles, children }: { roles: readonly string[]; children: ReactNode }) {
  const isAdmin = roles.includes("OPS_ADMIN");
  const isReviewer = roles.includes("OPS_REVIEWER");
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState("");

  const clinics = useLoad(isAdmin, attempt, async () => (await sessionGet("/api/v1/ops/clinics")).data.items);
  const usage = useLoad(isAdmin, attempt, async () => (await sessionGet("/api/v1/ops/clinic-usage", { query: { weeks: "4" } })).data);
  const waiting = useLoad(
    isReviewer,
    attempt,
    async () => (await sessionGet("/api/v1/ops/applications", { query: { queue: "waiting" } })).data.items,
  );

  const refresh = useCallback(() => setAttempt((n) => n + 1), []);
  const value = useMemo<OpsData>(
    () => ({ isAdmin, isReviewer, clinics, usage, waiting, refresh, query, setQuery }),
    [isAdmin, isReviewer, clinics, usage, waiting, refresh, query],
  );
  return <OpsDataContext.Provider value={value}>{children}</OpsDataContext.Provider>;
}

const UPDATED = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

/** "22 Dec 2026, 20:02 IST": when the figures were made (the usage report's `generated_at`). */
export function updatedLabel(iso: string): string {
  return `${UPDATED.format(new Date(iso))} IST`;
}
