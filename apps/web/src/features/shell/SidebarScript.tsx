import { headers } from "next/headers";

import { nonceFrom } from "@/features/pwa/RegisterServiceWorker";
import { SIDEBAR_SCRIPT } from "@/lib/shell/sidebar";

/**
 * M10-P2b (issue #100): collapses the sidebar before the shell paints, so a collapsed-sidebar
 * user sees no open-then-collapse jump. A few hundred bytes with this response's CSP nonce.
 * Rendered by the clinic and ops layouts, beside `ThemeScript`.
 */
export async function SidebarScript() {
  const nonce = nonceFrom((await headers()).get("Content-Security-Policy"));
  return <script nonce={nonce} dangerouslySetInnerHTML={{ __html: SIDEBAR_SCRIPT }} />;
}
