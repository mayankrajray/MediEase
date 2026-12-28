import type { Metadata } from "next";

import { ClinicSettingsPage } from "@/features/clinic-settings/ClinicSettingsPage";

export const metadata: Metadata = { title: "Clinic · MediEase" };

/** The clinic's details and doctors (issue #131; FR-ORG-01, FR-ORG-02), owners only. */
export default function ClinicPage() {
  return <ClinicSettingsPage />;
}
