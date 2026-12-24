import localFont from "next/font/local";

/**
 * M10-P3 (issue #104): Manrope for the patient sign-in pages, from the same file as `BRAND_FONT`
 * (./fonts.ts) but never preloaded. A module of its own, because Next.js preloads every font
 * declared in a module a route imports. The frame (components/ui/auth-frame.css) uses it from
 * 768 px only, and a browser downloads a font only for text drawn in it, so phones keep the system
 * font and the patient pages' 200 KB budget (NFR-02).
 */
const manropeWide = localFont({
  src: "./fonts/manrope-latin-wght.woff2",
  weight: "200 800",
  style: "normal",
  display: "swap",
  preload: false,
  variable: "--font-manrope-wide",
});

/** Sets `--font-manrope-wide` for `.me-auth-wide-font` (auth-frame.css). */
export const WIDE_BRAND_FONT = manropeWide.variable;
