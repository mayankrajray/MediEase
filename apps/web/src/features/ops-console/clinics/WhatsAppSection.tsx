"use client";

import { MessageCircle, Unplug } from "lucide-react";
import { useEffect, useId, useState, type FormEvent } from "react";

import { ErrorNotice } from "@/features/auth/ErrorNotice";
import { useSession } from "@/features/auth/SessionProvider";
import { ApiError } from "@/lib/api/client";
import type { components } from "@/lib/api/schema";
import { sessionDelete, sessionGet, sessionPut } from "@/lib/auth/refresh";

import { OpsDialog, useOpsToast } from "../ui";

export type WhatsAppConnection = components["schemas"]["WhatsAppConnection"];

type Load = { readonly status: "loading" } | { readonly status: "ready"; readonly connection: WhatsAppConnection | null } | { readonly status: "failed"; readonly error: unknown };

// The platform runs in India (M5-P6 decision 6A); ops read dates there.
const OPS_ZONE = "Asia/Kolkata";
// The API's own words for these are meant for ops; anything else goes to the error notice.
const SAID_BY_API = new Set(["MSG_CONNECTION_CHECK_FAILED", "MSG_NUMBER_IN_USE", "MSG_TEMPLATES_NOT_CONFIRMED"]);

function day(iso: string): string {
  return new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: OPS_ZONE }).format(new Date(iso));
}

/**
 * M8-P1 (FR-BIL-WA-01; Q1, Q-P1-3, Q-P1-4): the selected clinic's own WhatsApp number in the
 * inspector. Without one the clinic sends from MediEase's number. *Connect…* asks for the phone
 * number ID, the business account ID, the access token and the app secret, and the confirmation
 * that MediEase's templates are approved; the API checks them with Meta before saving and never
 * shows a secret again. A connection in error says so; *Replace…* and *Disconnect…* follow.
 */
export function WhatsAppSection({ clinicId, clinicName }: { clinicId: string; clinicName: string }) {
  const { endSession } = useSession();
  const toast = useOpsToast();
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [dialog, setDialog] = useState<"connect" | "disconnect" | null>(null);

  useEffect(() => {
    let cancelled = false;
    sessionGet("/api/v1/ops/clinics/{clinic_id}/whatsapp", { pathParams: { clinic_id: clinicId } }).then(
      ({ data }) => {
        if (!cancelled) setLoad({ status: "ready", connection: data.connection });
      },
      (failure: unknown) => {
        if (!cancelled && !endSession(failure)) setLoad({ status: "failed", error: failure });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [clinicId, attempt, endSession]);

  const connection = load.status === "ready" ? load.connection : null;

  return (
    <div className="space-y-2" aria-label="WhatsApp number" role="group">
      <span className="block text-xs font-bold uppercase tracking-wide text-slate-600">WhatsApp number</span>
      {load.status === "loading" && <p className="text-xs text-slate-600">Loading…</p>}
      {load.status === "failed" && <ErrorNotice error={load.error} onRetry={() => setAttempt((n) => n + 1)} />}
      {load.status === "ready" && (
        <div className="ops-wa-card">
          {connection === null ? (
            <p className="text-sm text-slate-700">Sends from MediEase&apos;s number. Connect the clinic&apos;s own WhatsApp Business number to send from it.</p>
          ) : (
            <div className="space-y-1 text-sm">
              <p className="flex flex-wrap items-center gap-2">
                <strong className="text-slate-900">{connection.display_phone}</strong>
                <span className="ops-wa-state" data-state={connection.status}>
                  {connection.status === "ACTIVE" ? "Sending" : "Error"}
                </span>
              </p>
              <p className="text-xs text-slate-600">
                {connection.verified_name} · quality {connection.quality_rating.toLowerCase()} · connected {day(connection.connected_at)}
              </p>
              <p className="font-mono text-xs text-slate-600">Phone number ID {connection.phone_number_id}</p>
              {connection.status === "ERROR" && (
                <p className="ops-invoice-warning" role="note">
                  Meta refused this number&apos;s token{connection.error_at !== null && ` on ${day(connection.error_at)}`}. The clinic&apos;s WhatsApp messages are not sent until you replace
                  it with a working token.
                </p>
              )}
            </div>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className="ops-invoice-secondary" onClick={() => setDialog("connect")}>
              <MessageCircle aria-hidden="true" className="size-4" />
              <span>{connection === null ? "Connect…" : "Replace…"}</span>
            </button>
            {connection !== null && (
              <button type="button" className="ops-invoice-secondary" onClick={() => setDialog("disconnect")}>
                <Unplug aria-hidden="true" className="size-4" />
                <span>Disconnect…</span>
              </button>
            )}
          </div>
        </div>
      )}
      {dialog === "connect" && (
        <ConnectDialog
          clinicId={clinicId}
          clinicName={clinicName}
          replacing={connection !== null}
          onClose={() => setDialog(null)}
          onConnected={(c) => {
            setDialog(null);
            setLoad({ status: "ready", connection: c });
            toast(`Connected ${c.display_phone} for ${clinicName}`);
          }}
        />
      )}
      {dialog === "disconnect" && connection !== null && (
        <DisconnectDialog
          clinicId={clinicId}
          clinicName={clinicName}
          connection={connection}
          onClose={() => setDialog(null)}
          onDisconnected={() => {
            setDialog(null);
            setLoad({ status: "ready", connection: null });
            toast(`Disconnected the WhatsApp number of ${clinicName}`);
          }}
        />
      )}
    </div>
  );
}

const FIELDS = [
  { key: "phone_number_id", label: "Phone number ID", type: "text", hint: "In Meta's WhatsApp Manager, under the number's API setup." },
  { key: "waba_id", label: "WhatsApp Business account ID", type: "text", hint: "The account the number belongs to." },
  { key: "access_token", label: "Access token", type: "password", hint: "A system user token with WhatsApp permissions. Never shown again." },
  { key: "app_secret", label: "App secret", type: "password", hint: "The clinic's Meta app secret, to accept its delivery reports. Never shown again." },
] as const;

type Values = Record<(typeof FIELDS)[number]["key"], string>;

function ConnectDialog({
  clinicId,
  clinicName,
  replacing,
  onClose,
  onConnected,
}: {
  clinicId: string;
  clinicName: string;
  replacing: boolean;
  onClose: () => void;
  onConnected: (connection: WhatsAppConnection) => void;
}) {
  const { endSession } = useSession();
  const baseId = useId();
  const [values, setValues] = useState<Values>({ phone_number_id: "", waba_id: "", access_token: "", app_secret: "" });
  const [approved, setApproved] = useState(false);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const [problem, setProblem] = useState<unknown>(null);
  const missing = FIELDS.filter((f) => values[f.key].trim() === "").map((f) => f.key);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setTried(true);
    if (busy || missing.length > 0 || !approved) return;
    setBusy(true);
    setSaid(null);
    setProblem(null);
    try {
      const body = { ...values, phone_number_id: values.phone_number_id.trim(), waba_id: values.waba_id.trim(), templates_approved: true };
      const { data } = await sessionPut("/api/v1/ops/clinics/{clinic_id}/whatsapp", body, { pathParams: { clinic_id: clinicId } });
      if (data.connection !== null) onConnected(data.connection);
    } catch (failure) {
      if (failure instanceof ApiError && SAID_BY_API.has(failure.code)) setSaid(failure.message);
      else if (!endSession(failure)) setProblem(failure);
    } finally {
      setBusy(false);
    }
  }

  return (
    <OpsDialog title={replacing ? "Replace the WhatsApp number" : "Connect a WhatsApp number"} crumb={clinicName} onClose={onClose}>
      <form onSubmit={(event) => void submit(event)} className="space-y-4 p-6" noValidate>
        <p className="text-sm text-slate-900">
          The clinic&apos;s own WhatsApp Cloud API number. MediEase checks it with Meta before saving; its messages then go out from this number, and Meta bills the clinic for them.
          {replacing && " The current number stops being used."}
        </p>
        {FIELDS.map((f, i) => {
          const id = `${baseId}-${f.key}`;
          const invalid = tried && missing.includes(f.key);
          return (
            <div key={f.key}>
              <label htmlFor={id} className="mb-1 block text-sm font-semibold text-slate-900">
                {f.label} <span className="text-brand-700">*</span>
              </label>
              <input
                id={id}
                type={f.type}
                autoComplete="off"
                spellCheck={false}
                {...(i === 0 ? { "data-autofocus": true } : {})}
                inputMode={f.type === "text" ? "numeric" : undefined}
                value={values[f.key]}
                onChange={(event) => setValues((v) => ({ ...v, [f.key]: event.target.value }))}
                aria-invalid={invalid}
                aria-describedby={`${id}-hint`}
                className="w-full rounded-lg border border-slate-300 bg-surface px-3 py-2 font-mono text-sm text-slate-900 focus:border-brand-700 focus:outline-none"
              />
              <p id={`${id}-hint`} className="mt-1 text-xs text-slate-600">
                {f.hint}
              </p>
              {invalid && <p className="mt-1 text-xs font-semibold text-danger">Enter the {f.label.toLowerCase()}.</p>}
            </div>
          );
        })}
        <label className="flex items-start gap-2 text-sm text-slate-900">
          <input type="checkbox" checked={approved} onChange={(event) => setApproved(event.target.checked)} className="mt-0.5 size-4" aria-invalid={tried && !approved} />
          <span>MediEase&apos;s message templates are approved in this WhatsApp Business account, under the same names.</span>
        </label>
        {tried && !approved && <p className="text-xs font-semibold text-danger">Confirm the templates are approved first; messages with a missing template fail.</p>}
        {said !== null && (
          <p role="alert" className="ops-invoice-warning">
            {said}
          </p>
        )}
        {problem !== null && <ErrorNotice error={problem} />}
        <div className="flex items-center justify-end gap-2.5 pt-2">
          <button type="button" onClick={onClose} className="ops-invoice-secondary">
            Go back
          </button>
          <button type="submit" disabled={busy} className="ops-invoice-primary">
            {busy ? "Checking with Meta…" : replacing ? "Check and replace" : "Check and connect"}
          </button>
        </div>
      </form>
    </OpsDialog>
  );
}

function DisconnectDialog({
  clinicId,
  clinicName,
  connection,
  onClose,
  onDisconnected,
}: {
  clinicId: string;
  clinicName: string;
  connection: WhatsAppConnection;
  onClose: () => void;
  onDisconnected: () => void;
}) {
  const { endSession } = useSession();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<unknown>(null);

  async function confirm() {
    setBusy(true);
    setProblem(null);
    try {
      await sessionDelete("/api/v1/ops/clinics/{clinic_id}/whatsapp", { pathParams: { clinic_id: clinicId } });
      onDisconnected();
    } catch (failure) {
      if (!endSession(failure)) setProblem(failure);
    } finally {
      setBusy(false);
    }
  }

  return (
    <OpsDialog title="Disconnect the WhatsApp number" crumb={clinicName} onClose={onClose}>
      <div className="space-y-4 p-6">
        <p className="text-sm text-slate-900">
          {connection.display_phone} stops being used. The clinic&apos;s messages go out from MediEase&apos;s number again, and its delivery reports are no longer accepted.
        </p>
        {problem !== null && <ErrorNotice error={problem} />}
        <div className="flex items-center justify-end gap-2.5 pt-2">
          <button type="button" onClick={onClose} className="ops-invoice-secondary">
            Go back
          </button>
          <button type="button" data-autofocus disabled={busy} onClick={() => void confirm()} className="ops-invoice-primary">
            {busy ? "Disconnecting…" : "Disconnect"}
          </button>
        </div>
      </div>
    </OpsDialog>
  );
}
