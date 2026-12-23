import type { Metadata } from "next";

import { CostsScreen } from "@/features/ops-console/costs/CostsScreen";

export const metadata: Metadata = { title: "Messaging costs · Ops · MediEase" };

export default function OpsMessagingCostsPage() {
  // M10-P2c (issue #102): the month, three tiles and each clinic's cost by channel.
  return <CostsScreen />;
}
