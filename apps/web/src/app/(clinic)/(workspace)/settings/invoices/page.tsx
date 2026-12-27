import type { Metadata } from "next";

import { InvoicesPage } from "@/features/invoices/InvoicesPage";

export const metadata: Metadata = { title: "Invoices · MediEase" };

/** MediEase's monthly invoices to the clinic (M8-P6, FR-BIL-WA-02), owners only. */
export default function Invoices() {
  return <InvoicesPage />;
}
