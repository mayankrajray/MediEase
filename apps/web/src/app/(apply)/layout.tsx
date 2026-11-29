import type { ReactNode } from "react";

import { BRAND_FONT } from "@/app/fonts";
import { cx } from "@/components/ui/cx";

/**
 * The signed-out frame of applying to join MediEase (M6c-P1). English only in M6c (D2). No
 * session provider. M7c-P7: the brand font. The developer's design (29 Nov 2026, "Progressive
 * Role Matrix"): a light slate page; each page draws its own top bar (`ApplyHeader`), because the
 * form's bar carries the step tracker.
 */
export default function ApplyLayout({ children }: Readonly<{ children: ReactNode }>) {
  return <main lang="en" className={cx(BRAND_FONT, "flex min-h-screen flex-col bg-[#f8fafc] text-slate-900")}>{children}</main>;
}
