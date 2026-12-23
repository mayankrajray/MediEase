import type { Metadata } from "next";

import { ApplicationsScreen } from "@/features/ops-console/applications/ApplicationsScreen";

export const metadata: Metadata = { title: "Applications · Ops · MediEase" };

/** M6c-P2: the reviewer's queue (OPS_REVIEWER; the API enforces it), as the M10-P2c mockup draws it. */
export default function OpsApplicationsPage() {
  return <ApplicationsScreen />;
}
