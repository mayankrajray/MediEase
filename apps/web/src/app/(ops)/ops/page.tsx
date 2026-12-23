import type { Metadata } from "next";

import { ClinicsScreen } from "@/features/ops-console/clinics/ClinicsScreen";

export const metadata: Metadata = { title: "Clinics · Ops · MediEase" };

export default function OpsHomePage() {
  // M10-P2c (issue #102): KPIs, the clinics and the selected clinic, as the mockup draws them.
  return <ClinicsScreen />;
}
