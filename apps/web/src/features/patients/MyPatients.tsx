"use client";

import { Search, SearchX, UserPlus, Users } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useId, useState, type FormEvent } from "react";

import { Avatar } from "@/components/ui/Avatar";
import { Button, buttonClasses } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHeader } from "@/components/ui/PageHeader";
import { ListSkeleton } from "@/components/ui/Skeleton";
import { TABLE, TABLE_WRAP, TD, TH, TR } from "@/components/ui/table";
import { ErrorNotice } from "@/features/auth/ErrorNotice";
import { useSession } from "@/features/auth/SessionProvider";
import { useClinic } from "@/features/shell/ClinicGate";
import type { components } from "@/lib/api/schema";
import { sessionGet } from "@/lib/auth/refresh";
import { formatDateTime } from "@/lib/format/time";

import { SEX_LABELS, ageText } from "./fields";
import "./patients.css";
import { patientPath } from "./RegisterPatientDrawer";
import { useRegisterPatient } from "./RegisterPatientProvider";

export type MyPatient = components["schemas"]["MyPatient"];
export const MY_PATIENTS_PAGE = 50;

type Load =
  | { readonly status: "loading" }
  | { readonly status: "ready"; readonly items: readonly MyPatient[]; readonly total: number; readonly more: boolean }
  | { readonly status: "failed"; readonly error: unknown };

/**
 * *My Patients* (M6a-P6, decision 5A; FR-UX-02, FR-UX-06): the patients I have seen as a doctor
 * here, latest visit first, 50 at a time, narrowed by name, code or phone like the lookup box.
 * Who and when only; each row opens the patient's profile. For doctors and practising owners:
 * anyone else is told so by the API.
 *
 * M10-P5b (issue #110), to mediease_doctor_redesign.html: the search and *Register* beside the
 * title, the total in the line under it, and an *Open* button on each row for the record.
 */
export function MyPatients() {
  const clinic = useClinic();
  const { clinic: choice, endSession } = useSession();
  const clinicId = choice.kind === "active" && choice.sendClinicHeader ? choice.membership.clinic_id : undefined;
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [loadingMore, setLoadingMore] = useState(false);
  const searchId = useId();
  const openRegister = useRegisterPatient();

  const page = useCallback(
    (offset: number) =>
      sessionGet("/api/v1/my-patients", {
        ...(clinicId === undefined ? {} : { clinicId }),
        query: { q: q === "" ? undefined : q, limit: String(MY_PATIENTS_PAGE), offset: String(offset) },
      }).then(({ data }) => data),
    [clinicId, q],
  );

  useEffect(() => {
    let cancelled = false;
    page(0).then(
      ({ items, total }) => {
        if (!cancelled) setLoad({ status: "ready", items, total, more: items.length < total });
      },
      (failure: unknown) => {
        if (!cancelled && !endSession(failure)) setLoad({ status: "failed", error: failure });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [page, attempt, endSession]);

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = text.trim();
    if (next === q) return;
    setLoad({ status: "loading" });
    setQ(next);
  }

  async function showMore(current: readonly MyPatient[]) {
    setLoadingMore(true);
    try {
      const { items: next, total } = await page(current.length);
      const items = [...current, ...next];
      setLoad({ status: "ready", items, total, more: next.length > 0 && items.length < total });
    } catch (failure) {
      if (!endSession(failure)) setLoad({ status: "failed", error: failure });
    } finally {
      setLoadingMore(false);
    }
  }

  return (
    <section className="space-y-4">
      <PageHeader
        title="My patients"
        description={`Patients you have seen in this clinic, latest visit first${countLine(load, q)}.`}
        actions={
          <div className="mine-tools">
            <form role="search" onSubmit={search} className="patients-search mine-search">
              <label htmlFor={searchId} className="sr-only">
                Find one of my patients
              </label>
              <Search aria-hidden="true" className="patients-search-icon" />
              <input
                id={searchId}
                type="search"
                value={text}
                maxLength={100}
                onChange={(event) => setText(event.target.value)}
                placeholder="Name, code or phone"
                className="patients-search-input"
              />
            </form>
            {openRegister !== null && (
              <Button variant="primary" icon={<UserPlus className="size-4" />} onClick={() => openRegister()}>
                Register
              </Button>
            )}
          </div>
        }
      />

      {load.status === "loading" && <ListSkeleton label="Loading your patients…" rows={4} />}
      {load.status === "failed" && (
        <div className="max-w-xl">
          <ErrorNotice
            error={load.error}
            onRetry={() => {
              setLoad({ status: "loading" });
              setAttempt((n) => n + 1);
            }}
          />
        </div>
      )}
      {load.status === "ready" && load.items.length === 0 && (
        <EmptyState
          icon={q === "" ? <Users className="size-5" /> : <SearchX className="size-5" />}
          title={q === "" ? "You have not seen any patients here yet." : "None of your patients match."}
        >
          {q === "" ? "A patient appears here once you start their consultation." : "Try another name, code or phone."}
        </EmptyState>
      )}
      {load.status === "ready" && load.items.length > 0 && (
        <div className={TABLE_WRAP}>
          <table role="table" className={TABLE}>
            <caption className="sr-only">My patients, latest visit first</caption>
            <thead role="rowgroup">
              <tr role="row">
                <th role="columnheader" scope="col" className={TH}>Patient</th>
                <th role="columnheader" scope="col" className={TH}>Age and sex</th>
                <th role="columnheader" scope="col" className={TH}>Last visit</th>
                <th role="columnheader" scope="col" className={TH}>Visits</th>
                <th role="columnheader" scope="col" className={`${TH} text-right`}>Record</th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              {load.items.map((p) => (
                <tr role="row" key={p.id} className={TR}>
                  <th role="rowheader" scope="row" className={`${TD} font-medium`}>
                    <span className="flex items-center gap-3">
                      <Avatar name={p.full_name} size="sm" />
                      <span className="min-w-0">
                        <Link href={patientPath(p.id)} className="break-words font-semibold text-brand-800 underline-offset-2 hover:underline">
                          {p.full_name}
                        </Link>
                        <span className="block text-sm font-normal tabular-nums text-slate-700">{p.code}</span>
                      </span>
                    </span>
                  </th>
                  <td role="cell" data-label="Age and sex" className={TD}>
                    {ageText(p)} · {SEX_LABELS[p.sex]}
                  </td>
                  <td role="cell" data-label="Last visit" className={`${TD} tabular-nums`}>
                    {formatDateTime(p.last_visit_at, clinic.timezone)}
                  </td>
                  <td role="cell" data-label="Visits" className={`${TD} tabular-nums`}>
                    {p.visits}
                  </td>
                  <td role="cell" data-label="" className={`${TD} md:text-right`}>
                    {/* The name starts with the word shown, so voice control finds it (WCAG 2.5.3). */}
                    <Link href={patientPath(p.id)} aria-label={`Open ${p.full_name}'s record`} className={buttonClasses("secondary", "sm")}>
                      Open
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {load.status === "ready" && load.more && (
        <div className="flex justify-center">
          <Button loading={loadingMore} onClick={() => void showMore(load.items)}>
            {loadingMore ? "Loading…" : "Show more"}
          </Button>
        </div>
      )}
    </section>
  );
}

/** " (16 total)", " (3 matches)": nothing until the list has loaded. */
function countLine(load: Load, q: string): string {
  if (load.status !== "ready") return "";
  return q === "" ? ` (${load.total} total)` : ` (${load.total} ${load.total === 1 ? "match" : "matches"})`;
}
