import { cx } from "@/components/ui/cx";

export type GoogleIntent = "staff" | "patient";

export const GOOGLE_START_PATH = "/api/v1/auth/google/start";

/**
 * Where "Continue with Google" goes (M6a-P3, ADR-0015 decision 3). A plain link to the API,
 * which runs the whole OpenID Connect flow: no Google script on our pages, so the CSP is
 * unchanged. An email already typed is passed as `login_hint`, so Google pre-selects that
 * account (and the local fake provider signs that email in).
 */
export function googleStartHref(intent: GoogleIntent, next: string, email?: string): string {
  const query = new URLSearchParams({ intent, next });
  const hint = email?.trim();
  if (hint && hint.includes("@")) {
    query.set("login_hint", hint);
  }
  return `${GOOGLE_START_PATH}?${query.toString()}`;
}

export function GoogleButton({
  intent,
  next,
  email,
  soft = false,
}: {
  intent: GoogleIntent;
  next: string;
  email?: string;
  /**
   * The staff sign-in page's look (the developer's design, 29 Nov 2026): a light grey outline,
   * a soft shadow and "Sign in with Google", between hairlines with a small "or".
   */
  soft?: boolean;
}) {
  return (
    <div className={soft ? "space-y-6" : "space-y-4"}>
      <p className={cx("flex items-center", soft ? "gap-3.5 text-[12.5px] text-[#64748b]" : "gap-3 text-sm text-slate-700")} aria-hidden="true">
        <span className={cx("h-px flex-1", soft ? "bg-[#e2e8f0]" : "bg-slate-200")} />
        or
        <span className={cx("h-px flex-1", soft ? "bg-[#e2e8f0]" : "bg-slate-200")} />
      </p>
      {/* Full-page navigation on purpose: the API answers with redirects, not JSON. The look follows
          Google's own sign-in button (light theme: white, #747775 outline, #1F1F1F text, the
          four-colour "G"), drawn inline so no Google file or script loads and the CSP holds. */}
      <a
        href={googleStartHref(intent, next, email)}
        className={cx(
          // Full width on a phone (an easy target); from tablet width a compact button in the middle.
          "mx-auto flex w-full cursor-pointer select-none items-center justify-center rounded-lg bg-white px-5 font-medium sm:w-fit",
          "transition-all duration-200 ease-brand motion-reduce:transition-none",
          soft
            ? "min-h-11 gap-2.5 border border-[#e2e8f0] text-[13.5px] text-[#334155] shadow-[0_2px_6px_rgba(15,23,42,0.04)] hover:bg-[#f8fafc] active:scale-[0.995] sm:min-w-[215px]"
            : "min-h-10 gap-3 border border-[#747775] py-2 text-base text-[#1f1f1f] shadow-xs hover:bg-[#f8f9fa] active:bg-[#f1f3f4]",
        )}
      >
        <GoogleMark />
        {soft ? "Sign in with Google" : "Continue with Google"}
      </a>
    </div>
  );
}

/** Google's "G" logo in its four brand colours, 20 px, decorative (the link's words name it). */
function GoogleMark() {
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 48 48" className="size-[18px] shrink-0">
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  );
}
