import type { Metadata } from "next";

import { InvoicesScreen } from "@/features/ops-console/invoices/InvoicesScreen";

export const metadata: Metadata = { title: "Invoices · Ops · MediEase" };

export default function OpsInvoicesPage() {
  // M8-P6 (FR-BIL-WA-02): every clinic's MediEase invoices, with their actions.
  return <InvoicesScreen />;
}
