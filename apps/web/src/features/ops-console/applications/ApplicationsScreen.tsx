"use client";

import { Inbox, Plus } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { cx } from "@/components/ui/cx";
import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorNotice } from "@/features/auth/ErrorNotice";
import { useSession } from "@/features/auth/SessionProvider";
import { STATUS_LABELS, type ApplicationSummary, type Queue } from "@/features/ops/reviewer/api";
import { sessionGet } from "@/lib/auth/refresh";
import { formatDateTime } from "@/lib/format/time";

import { useOpsData } from "../OpsData";
import { OpsHeading } from "../ui";

const QUEUES: readonly { readonly key: Queue; readonly label: string }[] = [
  { key: "waiting", label: "Waiting" },
  { key: "review", label: "Under review" },
  { key: "decided", label: "Decided" },
];

type Queues = Readonly<Record<Queue, readonly ApplicationSummary[] | undefined>>;

/**
 * M10-P2c (issue #102): the reviewer's queue (M6c-P2; spec clinic-onboarding R25) as the mockup
 * draws it: *Clinic applications* and *Create clinic directly*, the tabs Waiting, Under review and
 * Decided with their counts, each application as a card (oldest first, the duplicate flag, times
 * in IST), or the empty state naming the queue. OPS_REVIEWER; the API enforces it.
 */
export function ApplicationsScreen() {
  const { endSession } = useSession();
  const { isAdmin } = useOpsData();
  const [queue, setQueue] = useState<Queue>("waiting");
  const [queues, setQueues] = useState<Queues>({ waiting: undefined, review: undefined, decided: undefined });
  const [error, setError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    // Every tab's count shows at once, so the three queues load together.
    Promise.all(QUEUES.map(({ key }) => sessionGet("/api/v1/ops/applications", { query: { queue: key } }))).then(
      ([waiting, review, decided]) => {
        if (!cancelled) setQueues({ waiting: waiting?.data.items, review: review?.data.items, decided: decided?.data.items });
      },
      (failure: unknown) => {
        if (!cancelled && !endSession(failure)) setError(failure);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [attempt, endSession]);

  const items = queues[queue];
  const label = QUEUES.find((q) => q.key === queue)?.label ?? "";

  return (
    <section className="space-y-6" aria-label="Clinic applications">
      <OpsHeading
        title="Clinic applications"
        sub="Review incoming clinic applications and doctor registrations before going live."
        align="center"
      >
        {isAdmin && (
          <Link
            href="/ops/clinics/new"
            className="inline-flex items-center gap-1.5 self-start rounded-lg bg-primary px-3.5 py-2 text-sm font-semibold text-white transition-colors hover:bg-primary-hover"
          >
            <Plus aria-hidden="true" className="size-4" />
            <span>Create clinic directly</span>
          </Link>
        )}
      </OpsHeading>

      <div className="overflow-hidden rounded-xl border border-line bg-surface">
        <div role="tablist" aria-label="Queue" className="flex items-center gap-2 overflow-x-auto border-b border-line px-5 pt-4">
          {QUEUES.map((q) => {
            const active = q.key === queue;
            const n = queues[q.key]?.length;
            return (
              <button
                key={q.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setQueue(q.key)}
                className={cx(
                  "whitespace-nowrap border-b-2 px-3.5 py-2 text-sm font-semibold",
                  active ? "border-brand-700 text-brand-900" : "border-transparent text-slate-600 hover:text-slate-900",
                )}
              >
                {q.label}{" "}
                <span
                  className={cx(
                    "ml-1 rounded-full px-1.5 py-0.5 text-xs",
                    active ? "bg-brand-50 text-brand-900" : "bg-slate-100 text-slate-800",
                  )}
                >
                  {n === undefined ? "–" : n}
                </span>
              </button>
            );
          })}
        </div>

        <div role="tabpanel" aria-label={`${label} applications`}>
          {error !== null ? (
            <div className="p-5">
              <ErrorNotice
                error={error}
                onRetry={() => {
                  setError(null);
                  setAttempt((n) => n + 1);
                }}
              />
            </div>
          ) : items === undefined ? (
            <div className="space-y-3 p-5" aria-busy="true">
              <p role="status" className="sr-only">
                Loading applications
              </p>
              <Skeleton className="h-16 rounded-xl" />
              <Skeleton className="h-16 rounded-xl" />
            </div>
          ) : items.length === 0 ? (
            <div className="mx-auto max-w-md p-12 text-center">
              <div className="mx-auto mb-3 flex size-12 items-center justify-center rounded-full bg-brand-50 text-brand-700">
                <Inbox aria-hidden="true" className="size-6" />
              </div>
              <h2 className="text-lg font-semibold text-slate-900">No applications here.</h2>
              <p className="mt-1 text-sm text-slate-600">
                All clinic applications in the <strong>{label}</strong> queue are clear. New applications submitted from the
                landing page will appear here for manual verification.
              </p>
            </div>
          ) : (
            <ul aria-label={`${label} applications`} className="divide-y divide-line">
              {items.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 transition-colors hover:bg-canvas/70">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link href={`/ops/applications/${a.id}`} className="font-mono text-sm font-bold text-brand-800 hover:underline">
                        {a.reference}
                      </Link>
                      <span className="rounded-full border border-line bg-surface-muted px-2 py-0.5 text-xs font-semibold text-slate-800">
                        {a.kind === "SOLO_DOCTOR" ? "Solo doctor" : "Clinic"}
                      </span>
                      {a.possible_duplicate && (
                        <span className="rounded-full border border-amber-300 bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-950">
                          Possible duplicate
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-sm font-semibold text-slate-900">
                      {a.clinic_name}, {a.city}
                    </p>
                    <p className="text-xs text-slate-600">
                      {a.doctors} {a.doctors === 1 ? "doctor" : "doctors"} · confirmed {formatDateTime(a.email_verified_at, "Asia/Kolkata")}
                    </p>
                  </div>
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-800">{STATUS_LABELS[a.status]}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
