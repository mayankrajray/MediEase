"use client";

import { Download } from "lucide-react";
import { useId, useState } from "react";

import { cx } from "@/components/ui/cx";
import { ErrorNotice } from "@/features/auth/ErrorNotice";
import { useSession } from "@/features/auth/SessionProvider";
import { downloadCsv } from "@/features/ops/usage";
import {
  COLUMNS,
  fileProblem,
  importable,
  plural,
  problemText,
  TEMPLATE_CSV,
  type ImportReport,
} from "@/features/ops/patientImportReport";
import { sessionPostRaw } from "@/lib/auth/refresh";

import { useOpsData, type OpsClinic } from "../OpsData";
import { OpsDialog, useOpsToast } from "../ui";

const PATH = "/api/v1/ops/clinics/{clinic_id}/patient-imports";

type Step =
  | { readonly kind: "idle" }
  | { readonly kind: "checking" }
  | { readonly kind: "checked"; readonly report: ImportReport }
  | { readonly kind: "importing"; readonly report: ImportReport }
  | { readonly kind: "done"; readonly report: ImportReport }
  | { readonly kind: "failed"; readonly error: unknown };

/**
 * M10-P2c (issue #102): *Import patients* as the mockup's dialog over Clinics: the CSV file and
 * *Check file* beside the columns and *Download a blank template*. Nothing is saved until
 * *Import*: the check is the same request with `dry_run=true` (M9-P1 patient import, spec
 * clinic-import), so the counts shown are the import's own.
 */
export function ImportDialog({ clinic, onClose }: { clinic: OpsClinic; onClose: () => void }) {
  const { endSession } = useSession();
  const { refresh } = useOpsData();
  const toast = useOpsToast();
  const inputId = useId();
  const [file, setFile] = useState<File | null>(null);
  const [problem, setProblem] = useState<string>();
  const [step, setStep] = useState<Step>({ kind: "idle" });
  const busy = step.kind === "checking" || step.kind === "importing";
  const report = step.kind === "checked" || step.kind === "importing" || step.kind === "done" ? step.report : null;

  async function send(dryRun: boolean) {
    if (file === null) return;
    const previous = report;
    setStep(dryRun || previous === null ? { kind: "checking" } : { kind: "importing", report: previous });
    try {
      const { data } = await sessionPostRaw(PATH, file, "text/csv", {
        pathParams: { clinic_id: clinic.id },
        query: { dry_run: dryRun ? "true" : "false" },
        timeoutMs: 60_000,
      });
      setStep(dryRun ? { kind: "checked", report: data } : { kind: "done", report: data });
      if (!dryRun) {
        toast(`Imported ${plural(data.imported, "patient")} into ${clinic.name}`);
        refresh();
      }
    } catch (failure) {
      if (!endSession(failure)) setStep({ kind: "failed", error: failure });
    }
  }

  const canCheck = file !== null && problem === undefined && !busy;

  return (
    <OpsDialog title="Import patients" crumb={`Clinics > ${clinic.name}`} width="2xl" onClose={onClose}>
      <div className="space-y-4 p-6">
        <p className="text-sm text-slate-600">
          {clinic.name}. Check the clinic&apos;s patient list first; nothing is saved until you choose Import.
        </p>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
          <div className="flex flex-col justify-between rounded-xl border border-dashed border-slate-300 bg-canvas/50 p-5 md:col-span-7">
            <div className="space-y-2">
              <label htmlFor={inputId} className="block text-sm font-semibold text-slate-900">
                CSV file
              </label>
              <input
                id={inputId}
                data-autofocus
                type="file"
                accept=".csv,text/csv"
                disabled={busy}
                onChange={(event) => {
                  const chosen = event.target.files?.[0] ?? null;
                  setFile(chosen);
                  setProblem(chosen === null ? undefined : fileProblem(chosen));
                  setStep({ kind: "idle" });
                }}
                className="block w-full text-xs text-slate-600 file:mr-3 file:rounded-lg file:border file:border-slate-300 file:bg-surface file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-slate-900 hover:file:bg-surface-muted"
              />
              <p className="text-xs text-slate-500">Saved as CSV UTF-8 from Excel or Google Sheets, up to 2 MB and 5,000 rows.</p>
              {problem !== undefined && <p className="text-xs font-semibold text-danger">{problem}</p>}
            </div>

            {report !== null && <ReportSummary report={report} done={step.kind === "done"} />}
            {step.kind === "failed" && (
              <div className="mt-3">
                <ErrorNotice error={step.error} />
              </div>
            )}

            <div className="mt-4 flex flex-wrap gap-2">
              {step.kind === "checked" || step.kind === "importing" ? (
                <button
                  type="button"
                  disabled={busy || importable(step.report) === 0}
                  onClick={() => void send(false)}
                  className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500"
                >
                  {step.kind === "importing" ? "Importing…" : `Import ${plural(importable(step.report), "patient")}`}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={!canCheck}
                  onClick={() => void send(true)}
                  className={cx(
                    "rounded-lg px-4 py-2 text-sm font-semibold transition-colors",
                    canCheck ? "bg-primary text-white hover:bg-primary-hover" : "cursor-not-allowed bg-slate-100 text-slate-500",
                  )}
                >
                  {step.kind === "checking" ? "Checking…" : "Check file"}
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-col justify-between space-y-3 rounded-xl border border-line bg-surface-muted p-4 md:col-span-5">
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wide text-slate-600">Columns, in any order</h3>
              <ul className="mt-2 space-y-1 font-mono text-xs text-slate-900">
                {COLUMNS.map((column) => (
                  <li key={column}>{column}</li>
                ))}
              </ul>
            </div>
            <button
              type="button"
              onClick={() => {
                downloadCsv("mediease-patients-template.csv", TEMPLATE_CSV);
                toast("Downloaded blank CSV template");
              }}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-surface px-3 py-2 text-xs font-semibold text-brand-800 transition-colors hover:bg-brand-50"
            >
              <Download aria-hidden="true" className="size-3.5" />
              <span>Download a blank template</span>
            </button>
          </div>
        </div>
      </div>
    </OpsDialog>
  );
}

function ReportSummary({ report, done }: { report: ImportReport; done: boolean }) {
  const problems = report.errors.slice(0, 5);
  return (
    <div role="status" className="mt-3 space-y-1.5 rounded-lg border border-brand-200 bg-brand-50 p-2.5 text-xs font-medium text-brand-900">
      <p>
        {done
          ? `Imported ${plural(report.imported, "patient")}.`
          : `Checked ${plural(report.rows, "row")}: ${plural(importable(report), "patient")} ready to import, ${plural(report.invalid, "row")} with a problem.`}
      </p>
      {problems.length > 0 && (
        <ul className="list-disc space-y-0.5 pl-4 text-slate-800">
          {problems.map((error) => (
            <li key={`${error.row}-${error.field}`}>{problemText(error)}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
