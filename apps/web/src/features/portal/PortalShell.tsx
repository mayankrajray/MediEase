"use client";

import {
  CalendarDays,
  CircleUserRound,
  FileText,
  House,
  Languages,
  LogOut,
  Pill,
  Search,
  Sparkles,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";

import { Logo } from "@/components/ui/Logo";
import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorNotice, WithoutErrorRef } from "@/features/auth/ErrorNotice";
import type { components } from "@/lib/api/schema";
import { ThemeToggle } from "@/features/theme/ThemeToggle";
import { PORTAL_SIGN_IN_PATH, portalGet, portalPatch, portalPost } from "@/lib/auth/portal-session";
import { parsePortalLanguage, type PortalLanguage, type PortalStrings, portalStrings } from "@/lib/i18n/portal";

import { rememberPortalLanguage } from "./language-cookie";
import { PortalBell } from "./PortalBell";
import { portalReasonForEndedSession } from "./messages";
// M10-P4: the frame's look, for the portal's pages only.
import "./portal.css";

export type PatientAccount = components["schemas"]["PatientAccount"];

interface Portal {
  readonly account: PatientAccount;
  readonly s: PortalStrings;
  /** Sends an ended session back to sign-in, then to this screen (spec R25). True if it did. */
  readonly leave: (error: unknown) => boolean;
  readonly setLanguage: (language: PortalLanguage) => Promise<void>;
  readonly replaceAccount: (account: PatientAccount) => void;
  /** M6b-P6: a screen marked notifications read; the bell asks for its count again at once. */
  readonly refreshBell: () => void;
}

const PortalContext = createContext<Portal | null>(null);

export function usePortal(): Portal {
  const portal = useContext(PortalContext);
  if (portal === null) throw new Error("usePortal outside PortalShell");
  return portal;
}

type Load =
  | { readonly status: "loading" }
  | { readonly status: "ready"; readonly account: PatientAccount }
  | { readonly status: "failed"; readonly error: unknown }
  | { readonly status: "leaving" };

const TABS = [
  { href: "/portal", key: "home", Icon: House },
  { href: "/portal/appointments", key: "appointments", Icon: CalendarDays },
  // M6b-P3 (spec R36): the medicine plan.
  { href: "/portal/medicines", key: "medicines", Icon: Pill },
  { href: "/portal/prescriptions", key: "prescriptions", Icon: FileText },
  { href: "/portal/account", key: "account", Icon: CircleUserRound },
] as const;

/**
 * M10-P4 (mediease_patient_redesign.html): the sidebar's groups from 768 px. The bottom tab bar
 * below that keeps today's five tabs (developer, 24 Dec 2026).
 */
const SIDE = [
  {
    group: "myCare",
    links: [
      { href: "/portal", key: "home", Icon: House },
      { href: "/portal/appointments", key: "appointments", Icon: CalendarDays },
      { href: "/portal/medicines", key: "medicines", Icon: Pill },
      { href: "/portal/prescriptions", key: "prescriptionsBills", Icon: FileText },
    ],
  },
  {
    group: "discover",
    links: [
      { href: "/portal/find", key: "findDoctor", Icon: Search },
      { href: "/portal/assistant", key: "assistant", Icon: Sparkles },
    ],
  },
  { group: "settings", links: [{ href: "/portal/account", key: "account", Icon: CircleUserRound }] },
] as const;

/** "NK" for Neha Kapoor; one letter for a one-word name. */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const first = words[0]?.[0] ?? "";
  const last = words.length > 1 ? (words[words.length - 1]?.[0] ?? "") : "";
  return `${first}${last}`.toUpperCase();
}

const WIDE = "(min-width: 48rem)";

function subscribeQuery(query: string, listener: () => void): () => void {
  if (typeof window.matchMedia !== "function") return () => {};
  const list = window.matchMedia(query);
  list.addEventListener("change", listener);
  return () => list.removeEventListener("change", listener);
}

function subscribeWide(listener: () => void): () => void {
  return subscribeQuery(WIDE, listener);
}

const LARGE = "(min-width: 64rem)";
const subscribeLarge = (listener: () => void) => subscribeQuery(LARGE, listener);

/** M10-P4: from 1024 px, where two-column screens (the prescription reader) open. */
export function useLarge(): boolean {
  return useSyncExternalStore(
    subscribeLarge,
    () => typeof window.matchMedia === "function" && window.matchMedia(LARGE).matches,
    () => false,
  );
}

/**
 * M10-P4: whether the sidebar (from 768 px) or the bottom tabs are the navigation. `null` on the
 * server and during hydration, when both are sent and portal.css shows the right one; after that
 * only one is in the page, so assistive technology and tests meet one "Patient app" navigation.
 * Without matchMedia (an old browser, or tests) it is the phone's tabs.
 */
export function useWide(): boolean | null {
  return useSyncExternalStore(
    subscribeWide,
    () => typeof window.matchMedia === "function" && window.matchMedia(WIDE).matches,
    () => null,
  );
}

function isCurrent(pathname: string, href: string): boolean {
  return href === "/portal" ? pathname === "/portal" : pathname === href || pathname.startsWith(`${href}/`);
}

/**
 * The signed-in portal (M6b-P2, decision 1A; spec R15, R21, R25): who is signed in, in which
 * language, a header with the switch and the tab bar (bottom below 768 px). Every screen reads the
 * account and the words from here; each loads only its own data.
 *
 * M10-P4 (issue #106, mediease_patient_redesign.html): from 768 px a sidebar (My care, Discover &
 * help, Settings; the patient and Sign out at its foot) replaces the tabs, and the header carries
 * "MediEase for patients", the language switch, Find a doctor, the light/dark switch and the bell.
 * Below 768 px the header and the bottom tab bar stay (developer, 24 Dec 2026). The look is in
 * portal.css, on the theme's variables, so dark mode follows.
 */
export function PortalShell({ children }: Readonly<{ children: ReactNode }>) {
  const router = useRouter();
  const pathname = usePathname();
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [switching, setSwitching] = useState(false);
  const [bellTick, setBellTick] = useState(0);
  const refreshBell = useCallback(() => setBellTick((n) => n + 1), []);
  const [signingOut, setSigningOut] = useState(false);
  const wide = useWide();

  const leave = useCallback(
    (error: unknown): boolean => {
      const reason = portalReasonForEndedSession(error);
      if (reason === undefined) return false;
      setLoad({ status: "leaving" });
      const query = new URLSearchParams({ reason });
      // Keep the query (M6b-P4): the booking request form's chosen time is in it.
      const here = `${pathname}${typeof window === "undefined" ? "" : window.location.search}`;
      if (pathname !== "/portal") query.set("next", here);
      // M10-P3: the patient tab, whose address already has `?role=patient`.
      router.replace(`${PORTAL_SIGN_IN_PATH}&${query.toString()}`);
      return true;
    },
    [router, pathname],
  );

  useEffect(() => {
    let cancelled = false;
    portalGet("/api/v1/portal/me").then(
      ({ data }) => {
        if (cancelled) return;
        rememberPortalLanguage(parsePortalLanguage(data.account.language));
        setLoad({ status: "ready", account: data.account });
      },
      (error: unknown) => {
        if (!cancelled && !leave(error)) setLoad({ status: "failed", error });
      },
    );
    return () => {
      cancelled = true;
    };
    // The account is read once per visit to the portal, not on every tab change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  const account = load.status === "ready" ? load.account : undefined;
  const language = parsePortalLanguage(account?.language);
  const s = portalStrings(language);

  const setLanguage = useCallback(
    async (next: PortalLanguage) => {
      const { data } = await portalPatch("/api/v1/portal/me", { language: next });
      rememberPortalLanguage(next);
      setLoad({ status: "ready", account: data.account });
    },
    [],
  );

  const portal = useMemo<Portal | null>(
    () =>
      account === undefined
        ? null
        : {
            account,
            s,
            leave,
            setLanguage,
            replaceAccount: (next) => setLoad({ status: "ready", account: next }),
            refreshBell,
          },
    [account, s, leave, setLanguage, refreshBell],
  );

  async function switchLanguage() {
    if (switching) return;
    setSwitching(true);
    try {
      await setLanguage(language === "hi" ? "en" : "hi");
    } catch (error) {
      if (!leave(error)) setLoad({ status: "failed", error });
    } finally {
      setSwitching(false);
    }
  }

  async function signOut() {
    setSigningOut(true);
    try {
      await portalPost("/api/v1/portal/auth/sign-out", undefined);
    } catch {
      // The session may already be gone; leaving must still work.
    }
    router.replace(PORTAL_SIGN_IN_PATH);
  }

  if (load.status === "leaving") return null;

  const languageSwitch = (
    <button
      type="button"
      lang={language === "hi" ? "en" : "hi"}
      aria-label={s.switchLanguageLabel}
      onClick={() => void switchLanguage()}
      disabled={switching}
      className="me-portal-lang"
    >
      <Languages aria-hidden="true" />
      {s.switchLanguage}
    </button>
  );

  const frame = (
    <div lang={language} className="me-portal">
      {portal !== null && wide !== false && (
        <aside className="me-portal-side">
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="me-portal-brand">
              <Link href="/portal" prefetch={false} className="flex min-h-11 items-center">
                <Logo />
              </Link>
            </div>
            <nav aria-label={s.nav.label} className="me-portal-nav">
              {SIDE.map(({ group, links }) => (
                <div key={group}>
                  <p className="me-portal-group">{s.frame[group]}</p>
                  <ul>
                    {links.map(({ href, key, Icon }) => (
                      <li key={key}>
                        <Link
                          href={href}
                          prefetch={false}
                          aria-current={isCurrent(pathname, href) ? "page" : undefined}
                          className="me-portal-link"
                        >
                          <Icon aria-hidden="true" />
                          {key === "home" || key === "appointments" || key === "medicines" || key === "account"
                            ? s.nav[key]
                            : s.frame[key]}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </nav>
          </div>
          <div className="me-portal-foot">
            <div className="me-portal-person">
              <span aria-hidden="true" className="me-portal-initials">
                {initials(portal.account.full_name)}
              </span>
              <span className="min-w-0">
                <span className="block truncate text-sm font-bold text-slate-900">{portal.account.full_name}</span>
                <PatientCode s={s} />
              </span>
            </div>
            <button type="button" onClick={() => void signOut()} disabled={signingOut} className="me-portal-signout">
              <LogOut aria-hidden="true" className="size-4" />
              {signingOut ? s.account.signingOut : s.account.signOut}
            </button>
          </div>
        </aside>
      )}
      <div className="me-portal-col">
        <header className="me-portal-head">
          <div className="me-portal-bar">
            <Link href="/portal" prefetch={false} className="me-portal-phone-logo flex min-h-11 items-center text-lg font-bold text-slate-900">
              <Logo />
            </Link>
            <div className="me-portal-title">
              <span className="truncate text-sm font-bold text-slate-900">{s.frame.title}</span>
              <span className="me-portal-pill">{s.frame.pill}</span>
            </div>
            {portal !== null && (
              <div className="me-portal-tools">
                {languageSwitch}
                {/* From 768 px only, like the sidebar: a phone's Home has its own Find a doctor. */}
                {wide !== false && (
                  <Link href="/portal/find" prefetch={false} className="me-portal-find">
                    <Search aria-hidden="true" />
                    {s.frame.findDoctor}
                  </Link>
                )}
                <ThemeToggle toDark={s.frame.toDark} toLight={s.frame.toLight} />
                <PortalBell language={language} tick={bellTick} onEnded={leave} />
              </div>
            )}
          </div>
        </header>
        {portal !== null && wide !== true && (
          <nav aria-label={s.nav.label} className="me-portal-tabs">
            {/* Five tabs at 320 px: an icon over a short word, each tab as wide as its word. */}
            <ul className="mx-auto flex max-w-3xl">
              {TABS.map(({ key, href, Icon }) => {
                const current = isCurrent(pathname, href);
                return (
                  <li key={key} className="min-w-0 flex-auto">
                    <Link
                      href={href}
                      // M7c-P7 (M7): no viewport prefetch of all five tabs on every page (about
                      // 7 KB of a patient's mobile data, NFR-02); a tap still loads the tab.
                      prefetch={false}
                      aria-current={current ? "page" : undefined}
                      className={`relative flex min-h-14 flex-col items-center justify-center gap-0.5 whitespace-nowrap px-1 text-[0.6875rem] leading-tight transition-colors duration-200 ease-brand motion-reduce:transition-none sm:text-xs ${
                        current ? "font-semibold text-brand-800" : "text-slate-700 hover:text-slate-900"
                      }`}
                    >
                      {current && <span aria-hidden="true" className="absolute inset-x-3 top-0 h-[3px] rounded-b-full bg-brand-700" />}
                      <span aria-hidden="true" className={`grid h-7 w-12 place-items-center rounded-full ${current ? "bg-brand-50" : ""}`}>
                        <Icon className="size-5" strokeWidth={current ? 2.25 : 1.75} />
                      </span>
                      {s.nav[key]}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>
        )}
        <main id="main" className="me-portal-main">
          {load.status === "failed" && (
            <ErrorNotice
              error={load.error}
              onRetry={() => {
                setLoad({ status: "loading" });
                setAttempt((n) => n + 1);
              }}
            />
          )}
          {load.status === "loading" && <ScreenLoading label={s.loading} />}
          {portal !== null && <PortalContext.Provider value={portal}>{children}</PortalContext.Provider>}
        </main>
      </div>
    </div>
  );
  // M7c-P7: patients see what went wrong and what to do, never a reference to quote.
  return <WithoutErrorRef>{frame}</WithoutErrorRef>;
}

/**
 * M10-P4: the sidebar's "Patient · <code>", from the first linked record; nothing without one.
 * Asked for only where the sidebar is shown (from 768 px), so a phone makes no extra request and a
 * screen's own requests come first.
 */
function PatientCode({ s }: Readonly<{ s: PortalStrings }>) {
  const [code, setCode] = useState<string | null>(null);
  useEffect(() => {
    if (typeof window.matchMedia !== "function" || !window.matchMedia("(min-width: 48rem)").matches) return;
    let cancelled = false;
    portalGet("/api/v1/portal/links").then(
      ({ data }) => {
        if (!cancelled) setCode(data.items[0]?.patient_code ?? null);
      },
      () => undefined, // The code is extra; the screen says what failed.
    );
    return () => {
      cancelled = true;
    };
  }, []);
  return code === null ? null : <span className="block truncate text-xs text-slate-600">{s.frame.patientCode(code)}</span>;
}

export function ScreenLoading({ label }: Readonly<{ label: string }>) {
  return (
    <div className="space-y-3" aria-busy="true">
      <p role="status" className="sr-only">
        {label}
      </p>
      <Skeleton className="h-8 w-2/3" />
      <Skeleton className="h-24 w-full" />
    </div>
  );
}

/**
 * A section card of a portal screen. M7c-P7 (M7): an optional decorative `icon` beside the title,
 * an `action` (a link such as *See all*) at the heading's end, and `highlight` for the one card
 * a screen leads with. The title alone names the region.
 */
export function PortalCard({
  title,
  children,
  id,
  icon,
  action,
  highlight = false,
}: Readonly<{ title: string; children: ReactNode; id: string; icon?: ReactNode; action?: ReactNode; highlight?: boolean }>) {
  return (
    <section
      aria-labelledby={id}
      className={`min-w-0 space-y-3 rounded-card border bg-surface p-4 shadow-card sm:p-5 ${highlight ? "border-brand-200 ring-1 ring-brand-100" : "border-line"}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <h2 id={id} className="flex min-w-0 items-center gap-2.5 text-lg font-bold text-slate-900">
          {icon !== undefined && (
            <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-full bg-brand-50 text-brand-700 [&>svg]:size-[1.125rem]">
              {icon}
            </span>
          )}
          <span className="min-w-0 [overflow-wrap:anywhere]">{title}</span>
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}

/** A screen's one `h1`, with an optional line under it. */
export function PortalTitle({ children, sub }: Readonly<{ children: ReactNode; sub?: ReactNode }>) {
  return (
    <div className="space-y-1">
      <h1 className="text-2xl font-bold tracking-tight text-slate-900 text-balance">{children}</h1>
      {sub !== undefined && <p className="text-slate-700">{sub}</p>}
    </div>
  );
}

/** A quiet text link with a chevron (*See all*, *Open*); 44 px tall. */
export const PORTAL_LINK =
  "inline-flex min-h-11 shrink-0 items-center gap-1 rounded-md font-semibold text-brand-800 underline-offset-4 hover:underline focus-visible:underline";
