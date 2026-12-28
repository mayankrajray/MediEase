"use client";

/**
 * MediEase's invoices to the clinic (M8-P5, P6; FR-BIL-WA-02). Owners read the issued, paid and
 * cancelled ones, with a cancelled one's credit note (CLINIC_MANAGE); ops act on them from the ops
 * console. Amounts are paise.
 */

import { useMemo } from "react";

import { useSession } from "@/features/auth/SessionProvider";
import { fetchPdfAt } from "@/features/prescriptions/api";
import type { RequestOptions } from "@/lib/api/client";
import type { components } from "@/lib/api/schema";
import { sessionGet } from "@/lib/auth/refresh";

export type Invoice = components["schemas"]["Invoice"];
export type InvoiceLine = components["schemas"]["InvoiceLine"];
export type InvoiceList = components["schemas"]["InvoiceList"];

export interface InvoiceApi {
  readonly list: () => Promise<InvoiceList>;
  readonly pdf: (invoiceId: string) => Promise<Blob>;
  readonly creditNotePdf: (invoiceId: string) => Promise<Blob>;
}

export function useInvoiceApi(): InvoiceApi {
  const { clinic } = useSession();
  const clinicId = clinic.kind === "active" && clinic.sendClinicHeader ? clinic.membership.clinic_id : undefined;
  return useMemo(() => {
    const base: RequestOptions = clinicId === undefined ? {} : { clinicId };
    return {
      list: async () => (await sessionGet("/api/v1/clinic/invoices", base)).data,
      pdf: (invoiceId) => fetchPdfAt(`/api/v1/clinic/invoices/${encodeURIComponent(invoiceId)}/invoice.pdf`, clinicId),
      creditNotePdf: (invoiceId) => fetchPdfAt(`/api/v1/clinic/invoices/${encodeURIComponent(invoiceId)}/credit-note.pdf`, clinicId),
    };
  }, [clinicId]);
}

/** "3 Jan 2027" in the clinic's zone. */
export function formatDate(iso: string, timeZone: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "–";
  const options: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" };
  try {
    return new Intl.DateTimeFormat("en-IN", { ...options, timeZone }).format(date);
  } catch {
    return new Intl.DateTimeFormat("en-IN", { ...options, timeZone: "UTC" }).format(date);
  }
}

/** Open a PDF in the tab opened by the click, or download it when no tab could open. */
export function openPdf(load: Promise<Blob>, filename: string, onError: (failure: unknown) => void): void {
  const tab = window.open("", "_blank");
  load.then(
    (blob) => {
      const url = URL.createObjectURL(blob);
      if (tab !== null) tab.location.href = url;
      else {
        const a = document.createElement("a");
        a.href = url;
        a.download = filename;
        a.click();
      }
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    },
    (failure: unknown) => {
      tab?.close();
      onError(failure);
    },
  );
}
