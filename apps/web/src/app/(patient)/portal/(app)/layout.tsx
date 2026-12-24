import type { ReactNode } from "react";

import { WIDE_BRAND_FONT } from "@/app/fonts-wide";
import { PortalShell } from "@/features/portal/PortalShell";
import { RegisterServiceWorker } from "@/features/pwa/RegisterServiceWorker";
import { ThemeScript } from "@/features/theme/ThemeScript";
import { ThemeSync } from "@/features/theme/ThemeSync";
import { PWA_METADATA, PWA_VIEWPORT } from "@/lib/pwa/manifest";

// M7e-E1: the installable app's manifest link and iPhone tags (src/lib/pwa/manifest.ts).
export const metadata = PWA_METADATA;
export const viewport = PWA_VIEWPORT;

/**
 * The signed-in patient portal (M6b-P2, decision 1A); the proxy sends signed-out visitors to sign in.
 * M10-P4 (issue #106): dark mode, as on the clinic and ops screens (dark before the first paint,
 * then kept in step), and Manrope from 768 px, never preloaded (src/app/fonts-wide.ts).
 */
export default function PortalAppLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <div className={WIDE_BRAND_FONT}>
      <ThemeScript />
      <ThemeSync />
      <PortalShell>{children}</PortalShell>
      {/* M7e-E1: the installable app's service worker. */}
      <RegisterServiceWorker />
    </div>
  );
}