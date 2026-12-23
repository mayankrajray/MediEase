import type { ReactNode } from "react";

import { BRAND_FONT } from "@/app/fonts";
// M10-P2c (issue #102): the ops console's own stylesheet (see the file's header).
import "@/features/ops-console/ops.css";
import { SessionProvider } from "@/features/auth/SessionProvider";
import { RegisterServiceWorker } from "@/features/pwa/RegisterServiceWorker";
import { SidebarScript } from "@/features/shell/SidebarScript";
import { ThemeScript } from "@/features/theme/ThemeScript";
import { ThemeSync } from "@/features/theme/ThemeSync";
import { PWA_METADATA, PWA_VIEWPORT } from "@/lib/pwa/manifest";
import { OpsShell } from "@/features/ops-console/OpsShell";

// M7e-E1: the installable app's manifest link and iPhone tags (src/lib/pwa/manifest.ts).
export const metadata = PWA_METADATA;
export const viewport = PWA_VIEWPORT;

/** The ops console: platform staff only (spec R10). The API enforces it; this frames the screens. */
export default function OpsLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <div className={BRAND_FONT}>
      {/* M10-P2a (issue #98): dark before the first paint, then kept in step. */}
      <ThemeScript />
      <SidebarScript />
      <ThemeSync />
      <SessionProvider>
        <OpsShell>{children}</OpsShell>
      </SessionProvider>
      <RegisterServiceWorker />
    </div>
  );
}
