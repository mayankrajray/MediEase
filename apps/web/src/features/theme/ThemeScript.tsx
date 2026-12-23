import { headers } from "next/headers";

import { nonceFrom } from "@/features/pwa/RegisterServiceWorker";
import { THEME_SCRIPT } from "@/lib/theme/theme";

/**
 * M10-P2a (issue #98): sets the `dark` class before the clinic or ops screen paints, so a
 * dark-mode user sees no white flash. A few hundred bytes, with this response's CSP nonce (the
 * policy allows no other inline script). Rendered first by the clinic and ops layouts only;
 * `ThemeSync` keeps the class right after that, on client-side navigation and device changes.
 */
export async function ThemeScript() {
  const nonce = nonceFrom((await headers()).get("Content-Security-Policy"));
  return <script nonce={nonce} dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />;
}
