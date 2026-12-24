"use client";

import { X } from "lucide-react";
import Link from "next/link";
import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from "react";

import { cx } from "@/components/ui/cx";

/**
 * M10-P2c (issue #102): the pieces the ops screens share, drawn as mediease_ops_redesign.html
 * draws them. Colours are the theme tokens the mockup's palette maps to (ink = slate-900,
 * inkMuted = slate-600, inkSubtle = slate-500, borderLight = line, inset = surface-muted,
 * tealBrand = brand-700 / primary, mint = brand-50/100/200), so dark mode follows.
 */

type ClinicStatus = "ACTIVE" | "SUSPENDED" | "ONBOARDING";

export function StatusBadge({ status }: { status: ClinicStatus }) {
  if (status === "ACTIVE") {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-brand-200 bg-brand-50 px-2.5 py-0.5 text-xs font-semibold text-brand-900">
        <span aria-hidden="true" className="size-1.5 rounded-full bg-brand-700" />
        Active
      </span>
    );
  }
  return (
    <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-slate-300 bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-800">
      <span aria-hidden="true" className="size-1.5 rounded-full bg-slate-500" />
      {status === "SUSPENDED" ? "Suspended" : "Setting up"}
    </span>
  );
}

export function DeliveryBadge({ ok, label }: { ok: boolean; label: string }) {
  return (
    <span
      className={cx(
        "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold",
        ok ? "border border-brand-200 bg-brand-50 text-brand-900" : "bg-slate-100 text-slate-800",
      )}
    >
      {label}
    </span>
  );
}

/** Weekly visits as small bars; an empty week is a short grey bar. Labelled for screen readers. */
export function Sparkline({ values, labels }: { values: readonly number[]; labels: readonly string[] }) {
  const max = Math.max(...values, 1);
  return (
    <div className="flex h-7 items-end gap-1" role="img" aria-label={`Weekly visits: ${values.join(", ")}`}>
      {values.map((value, i) => (
        <div
          key={labels[i] ?? i}
          title={`${labels[i] ?? ""}: ${value} visits`}
          className={cx("w-2 rounded-t-sm transition-[height] duration-200", value === 0 ? "bg-line" : "bg-brand-700")}
          style={{ height: `${value === 0 ? 10 : Math.max(18, Math.round((value / max) * 100))}%` }}
        />
      ))}
    </div>
  );
}

/** A KPI tile: label, figure, sub-line and an icon; a link when it leads to a screen. */
export function KpiTile({
  label,
  value,
  sub,
  icon,
  href,
  tone = "teal",
}: {
  label: string;
  value: string;
  sub: string;
  icon: ReactNode;
  href?: string;
  tone?: "teal" | "mint" | "neutral";
}) {
  const body = (
    <>
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">{label}</p>
        <p className="mt-1 text-2xl font-bold text-slate-900">{value}</p>
        <p className={cx("mt-1 text-xs", href ? "font-medium text-brand-800 group-hover:underline" : "text-slate-500")}>{sub}</p>
      </div>
      <span
        aria-hidden="true"
        className={cx(
          "flex size-9 shrink-0 items-center justify-center rounded-lg",
          tone === "teal" && "bg-brand-50 text-brand-700",
          tone === "mint" && "bg-brand-100 text-brand-900",
          tone === "neutral" && "bg-slate-100 text-slate-800",
        )}
      >
        {icon}
      </span>
    </>
  );
  const frame = "flex items-start justify-between rounded-xl border border-line bg-surface p-4";
  return href ? (
    <Link href={href} className={cx(frame, "group text-left transition-colors hover:border-brand-700/50")}>
      {body}
    </Link>
  ) : (
    <div className={frame}>{body}</div>
  );
}

/**
 * The mockup's modal: a native `<dialog>` (focus kept inside, Escape and the backdrop close it,
 * focus returns to the opener), a header with an optional breadcrumb above the title, and a
 * close button. Render it only while open.
 */
export function OpsDialog({
  title,
  crumb,
  width = "lg",
  onClose,
  children,
}: {
  title: string;
  crumb?: string;
  width?: "lg" | "2xl";
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (dialog !== null && !dialog.open) {
      if (typeof dialog.showModal === "function") dialog.showModal();
      else dialog.setAttribute("open", "");
      dialog.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    }
    return () => opener?.focus();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === ref.current) onClose(); // the backdrop
      }}
      className={cx(
        "ops-modal m-auto max-h-[90vh] w-[calc(100%-2rem)] overflow-y-auto rounded-2xl border border-line bg-surface p-0 text-slate-900 shadow-2xl backdrop:bg-slate-900/30 backdrop:backdrop-blur-[3px]",
        width === "2xl" ? "max-w-2xl" : "max-w-lg",
      )}
    >
      <div className="flex items-center justify-between border-b border-line px-6 py-4">
        <div>
          {crumb !== undefined && <p className="text-xs font-semibold text-brand-800">{crumb}</p>}
          <h2 id={titleId} className={cx("text-lg font-bold text-slate-900", crumb !== undefined && "mt-0.5")}>
            {title}
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="rounded-lg p-1.5 text-slate-600 hover:bg-surface-muted hover:text-slate-900"
        >
          <X aria-hidden="true" className="size-5" />
        </button>
      </div>
      {children}
    </dialog>
  );
}

const ToastContext = createContext<(text: string) => void>(() => {});

/** The mockup's toast: bottom right, dark, a check mark, gone after 2.8 s; also read out. */
export function OpsToastProvider({ children }: { children: ReactNode }) {
  const [text, setText] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const show = useCallback((next: string) => {
    setText(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setText(null), 2800);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <ToastContext.Provider value={show}>
      {children}
      <div role="status" aria-live="polite" className="pointer-events-none fixed bottom-5 right-5 z-50">
        {text !== null && (
          <span className="flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-surface shadow-lg">
            <span aria-hidden="true" className="text-brand-100">
              ✓
            </span>
            {text}
          </span>
        )}
      </div>
    </ToastContext.Provider>
  );
}

export const useOpsToast = (): ((text: string) => void) => useContext(ToastContext);

/** A page's heading and sub-line, as each ops screen opens; its controls sit level with the heading
 * (`center`, Clinics and Applications) or with the sub-line's foot (`end`, Usage and Costs). */
export function OpsHeading({
  title,
  sub,
  align = "end",
  children,
}: {
  title: string;
  sub: ReactNode;
  align?: "center" | "end";
  children?: ReactNode;
}) {
  return (
    <div className={cx("flex flex-col justify-between gap-4 sm:flex-row", align === "center" ? "sm:items-center" : "sm:items-end")}>
      <div>
        <h1 className="text-2xl font-bold text-slate-900">{title}</h1>
        <p className="mt-0.5 text-sm text-slate-600">{sub}</p>
      </div>
      {children !== undefined && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}
