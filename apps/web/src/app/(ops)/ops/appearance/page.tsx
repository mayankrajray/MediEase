import type { Metadata } from "next";

import { AppearancePage } from "@/features/theme/AppearancePage";

export const metadata: Metadata = { title: "Appearance · MediEase" };

/** M10-P2a (issue #98): light, dark or the device's setting, in the ops console. */
export default function Appearance() {
  return <AppearancePage />;
}