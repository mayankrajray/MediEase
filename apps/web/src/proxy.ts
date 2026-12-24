/**
 * Runs before every request (Next.js 16 "proxy", formerly middleware).
 *
 * 1. Creates a per-request CSP nonce and passes the policy on the *request* so
 *    Next.js can read the nonce and stamp it on the scripts it renders, and on the
 *    *response* so the browser enforces it.
 * 2. Sends a visitor who has no `me_csrf` cookie to /sign-in. That cookie is the
 *    only session cookie a page request carries (`me_access` is scoped to /api,
 *    ADR-0006), so its absence means "never signed in, or signed out". This is a
 *    convenience that saves a signed-out visitor from seeing the dashboard shell,
 *    not a security check: a stale or forged cookie just reaches the client-side
 *    session provider, which asks the API, and the API enforces access on every
 *    request (M1-P6 design, concepts 2 and 3).
 * 3. M7e, A11: on every request, pages and /api alike, removes the client-address headers a
 *    browser may not set and, when configured, adds the browser's address for the API
 *    (src/lib/security/client-address.ts). API paths get only this step: they are rewritten to
 *    the Flask API and return JSON, so they need no nonce and no sign-in redirect.
 * 4. M10-P3 (issue #104): one sign-in address. `/sign-in?role=patient` is the patient tab: it is
 *    rendered by the portal's sign-in page (rewritten, so the portal's layout, scripts and budget
 *    apply, ADR-0015), and an old `/portal/sign-in` link is forwarded to it with its query.
 *    A rewrite does not run this proxy again, so the forward never loops.
 */

import { type NextRequest, NextResponse } from "next/server";

import { CSRF_COOKIE, PORTAL_CSRF_COOKIE } from "@/lib/api/csrf";
import { isPortalPath } from "@/lib/auth/safe-next";
import { forwardingConfig, withClientAddress } from "@/lib/security/client-address";
import { buildContentSecurityPolicy, newNonce } from "@/lib/security/headers";

export const CSP_HEADER = "Content-Security-Policy";

const SIGN_IN_PATH = "/sign-in";
const PORTAL_SIGN_IN_PATH = "/portal/sign-in";
const ROLE_PARAM = "role";
const PATIENT_ROLE = "patient";
const PUBLIC_PATHS: ReadonlySet<string> = new Set([
  SIGN_IN_PATH,
  "/status",
  "/livez",
  // M6a-P3: the patient portal's own sign-in and sign-up.
  PORTAL_SIGN_IN_PATH,
  "/portal/sign-up",
  // M6a-P4: asking for a reset link (staff and patients).
  "/forgot-password",
  "/portal/forgot-password",
  // M6c-P1: applying to join MediEase needs no account (FR-ONB-01, ADR-0020).
  "/apply",
  // M6c-P5 (FR-DIS-06): for crawlers.
  "/robots.txt",
  "/sitemap.xml",
  // M6c-P6: directory search (FR-DIS-01, 02).
  "/find",
  // M6c-P8: the landing page; a visitor with a session is sent on by the page itself.
  "/",
  // M7c-P7: the app icons (src/app/icon.svg, apple-icon.png) and the design-system showcase,
  // which shows sample components only, no data.
  "/icon.svg",
  "/apple-icon.png",
  "/design-system",
  // M7e-E1: the installable app's files. They hold no data and must load for anyone, signed in
  // or not, or the browser cannot install the app or show the offline page.
  "/manifest.webmanifest",
  "/sw.js",
  "/sw-register.js",
  "/offline.html",
]);
// /p/<token>: the patient's prescription page (M4-P5); the token and the last-4 check guard it.
// M6a-P4: emailed reset and verification links; the token in the path is the authority.
const PUBLIC_PREFIXES: readonly string[] = [
  "/invite/",
  "/p/",
  // M6b-P4: a clinic's public page; the clinic's slug in the path is the whole address (FR-PUB-01).
  "/c/",
  // M6b-P6: the live token page; the signed token in the path is the authority (ADR-0019).
  "/q/",
  // M6d-P4: a bill's receipt page; the token and the last-4 check guard it, like /p/.
  "/r/",
  // M6c-P1: the application's emailed confirmation link; the token in the path is the authority.
  "/apply/confirm/",
  "/reset-password/",
  "/portal/reset-password/",
  "/portal/verify-email/",
  // M7c-P7: the logo files (apps/web/public/brand), for emails, documents and social previews.
  "/brand/",
  // M7e-E1: the app icons rendered from the emblem (apps/web/public/icons).
  "/icons/",
];

/** Pages anyone may open without a session. */
export function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATHS.has(pathname) || PUBLIC_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

/** Paths that next.config rewrites to the API. */
function isApiPath(pathname: string): boolean {
  return pathname.startsWith("/api/") || pathname === "/health" || pathname === "/ready";
}

export function proxy(request: NextRequest): NextResponse {
  const { pathname, search } = request.nextUrl;
  const requestHeaders = withClientAddress(request.headers, forwardingConfig());
  if (isApiPath(pathname)) {
    return NextResponse.next({ request: { headers: requestHeaders } });
  }

  const csp = buildContentSecurityPolicy(newNonce(), {
    isDev: process.env.NODE_ENV === "development",
  });
  // The portal has its own session (ADR-0015 decision 2): its pages look for the portal's
  // CSRF cookie and send a signed-out visitor to the portal's sign-in, never the staff one.
  const portal = isPortalPath(pathname);
  const hint = portal ? PORTAL_CSRF_COOKIE : CSRF_COOKIE;
  const hasSessionHint = Boolean(request.cookies.get(hint)?.value);

  if (!hasSessionHint && !isPublicPath(pathname)) {
    // M10-P3: straight to the patient tab, not through the old address's forward.
    const signIn = new URL(SIGN_IN_PATH, request.url);
    if (portal) signIn.searchParams.set(ROLE_PARAM, PATIENT_ROLE);
    if (pathname !== "/" && pathname !== "/portal") {
      signIn.searchParams.set("next", `${pathname}${search}`);
    }
    const redirect = NextResponse.redirect(signIn);
    redirect.headers.set(CSP_HEADER, csp);
    return redirect;
  }

  // M10-P3: the old patient sign-in address keeps working, with `next` and `reason`.
  if (pathname === PORTAL_SIGN_IN_PATH) {
    const target = new URL(SIGN_IN_PATH, request.url);
    target.search = search;
    target.searchParams.set(ROLE_PARAM, PATIENT_ROLE);
    const redirect = NextResponse.redirect(target, 308);
    redirect.headers.set(CSP_HEADER, csp);
    return redirect;
  }

  requestHeaders.set(CSP_HEADER, csp);

  if (pathname === SIGN_IN_PATH && request.nextUrl.searchParams.get(ROLE_PARAM) === PATIENT_ROLE) {
    const patientTab = new URL(PORTAL_SIGN_IN_PATH, request.url);
    patientTab.search = search;
    const rewrite = NextResponse.rewrite(patientTab, { request: { headers: requestHeaders } });
    rewrite.headers.set(CSP_HEADER, csp);
    return rewrite;
  }

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set(CSP_HEADER, csp);
  return response;
}

export const config = {
  matcher: [
    {
      // Everything except static build assets and the favicon. M7e (A11): API paths are matched
      // too, so the client-address headers are cleaned and set before the rewrite to the API.
      // The two large-upload routes are not: Next buffers a matched request's body up to 10 MB
      // and cuts the rest, and an upload may be 10 MB plus framing (#30). Their route handler,
      // proxyWithLimit, applies the same client-address step itself.
      source:
        "/((?!_next/static|_next/image|favicon.ico|api/v1/portal/prescription-uploads$|api/v1/ops/clinics/[^/]+/patient-imports$).*)",
      // Prefetches do not render HTML, so they need no nonce.
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
