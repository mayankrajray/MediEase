import type { Metadata } from "next";

import { UsageScreen } from "@/features/ops-console/usage/UsageScreen";

export const metadata: Metadata = { title: "Clinic usage · Ops · MediEase" };

export default function OpsUsagePage() {
  // M10-P2c (issue #102): the window, tiles, the weekly chart and each clinic's details.
  return <UsageScreen />;
}
