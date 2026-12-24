"use client";

import {
  ArrowRight,
  BellRing,
  Bot,
  Building2,
  CalendarDays,
  ChevronRight,
  FileText,
  MailQuestion,
  Search,
  Sparkles,
} from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { ErrorNotice } from "@/features/auth/ErrorNotice";
import { AppPromptsGate } from "@/features/pwa/AppPromptsGate";
import { portalGet } from "@/lib/auth/portal-session";
import { formatPhone } from "@/lib/format/phone";
import { portalDate } from "@/lib/i18n/portal";

import {
  DEFAULT_ZONE,
  type PortalAppointmentGroup,
  type PortalLink,
  type PortalPrescription,
  type PortalReminder,
  usePortalLoad,
  zonesOf,
} from "./data";
import { VerifyBanner } from "./PortalAccountPage";
import { PORTAL_LINK, PortalCard, PortalTitle, ScreenLoading, usePortal } from "./PortalShell";
import { AppointmentRow, ReminderRow } from "./Rows";

interface HomeData {
  readonly links: readonly PortalLink[];
  readonly groups: readonly PortalAppointmentGroup[];
  readonly prescriptions: readonly PortalPrescription[];
  readonly reminders: readonly PortalReminder[];
  /** When it was read: "upcoming" is decided against this, not during render. */
  readonly now: number;
}

async function loadHome(): Promise<HomeData> {
  const links = (await portalGet("/api/v1/portal/links")).data.items;
  if (links.length === 0) return { links, groups: [], prescriptions: [], reminders: [], now: Date.now() };
  const [groups, prescriptions, reminders] = await Promise.all([
    portalGet("/api/v1/portal/appointments"),
    portalGet("/api/v1/portal/prescriptions"),
    portalGet("/api/v1/portal/reminders"),
  ]);
  return {
    links,
    groups: groups.data.items,
    prescriptions: prescriptions.data.items,
    reminders: reminders.data.items,
    now: Date.now(),
  };
}

const PRIMARY =
  "inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-lg bg-brand-700 px-5 font-semibold text-white shadow-sm transition-colors duration-200 ease-brand hover:bg-brand-800 motion-reduce:transition-none sm:w-auto";

/**
 * A whole-card link to another part of the portal: icon, title, one line, arrow; its visible words
 * name it. M10-P4: the mockup's quick-action tile (`.me-tile`, portal.css); `lead` is the teal one.
 */
function ActionTile({
  href,
  title,
  help,
  icon,
  lead = false,
}: Readonly<{ href: string; title: string; help: string; icon: ReactNode; lead?: boolean }>) {
  return (
    <Link href={href} prefetch={false} className={lead ? "me-tile me-tile-lead" : "me-tile"}>
      <span aria-hidden="true" className="me-tile-icon">
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="me-tile-title">{title}</span>
        <span className="me-tile-help">{help}</span>
      </span>
      <ArrowRight aria-hidden="true" className="me-tile-arrow" />
    </Link>
  );
}

/**
 * *Home* (M6b-P2; FR-PRT-05, spec R16, R17): the fresh dashboard with *Find a doctor* when nothing
 * is linked; else the next appointment, the latest prescription and what is coming up.
 * M7c-P7 (M7): the next appointment leads as the one highlighted card, each card has its icon and
 * its link at the heading's end, and *Find a doctor* and the assistant are whole-card links.
 *
 * M10-P4 (issue #106, mediease_patient_redesign.html): the greeting names the first linked clinic
 * and the patient code; three quick actions (Find a doctor, the latest prescription, the
 * assistant); then, from 1024 px, the next appointment and the latest prescription beside the
 * clinic's card, the install prompt and what is coming up. No figure is invented: a card without
 * its data is left out.
 */
export function Home() {
  const { account, s } = usePortal();
  const home = usePortalLoad(loadHome);
  const linked = home.status === "ready" && home.data.links.length > 0;
  const first = home.status === "ready" ? home.data.links[0] : undefined;

  return (
    <div className="space-y-5 md:space-y-6">
      <PortalTitle {...(first === undefined ? {} : { sub: s.home.clinicCode(first.clinic.name, first.patient_code) })}>
        {s.home.hello(account.full_name)}
      </PortalTitle>
      {!account.email_verified && account.sign_in_method === "PASSWORD" && <VerifyBanner />}
      {home.status === "loading" && <ScreenLoading label={s.loading} />}
      {home.status === "failed" && <ErrorNotice error={home.error} onRetry={home.retry} />}
      {home.status === "ready" && !linked && (
        <>
          {/* M7e-E1: install the app once, Add to Home Screen on an iPhone, Update when ready. */}
          <AppPromptsGate language={s.lang} />
          <Fresh />
          <PortalCard id="assistant-heading" title={s.assistant.title} icon={<Bot />}>
            <p className="text-slate-800">{s.assistant.openHelp}</p>
            <Link href="/portal/assistant" prefetch={false} className={PORTAL_LINK}>
              {s.assistant.open}
              <ChevronRight aria-hidden="true" className="size-4" />
            </Link>
          </PortalCard>
        </>
      )}
      {home.status === "ready" && linked && <Overview data={home.data} />}
    </div>
  );
}

function Fresh() {
  const { s } = usePortal();
  return (
    <>
      <PortalCard id="fresh-heading" title={s.home.noAppointments} icon={<CalendarDays />} highlight>
        <p className="text-slate-800">{s.home.freshHelp}</p>
        <Link href="/portal/find" prefetch={false} className={PRIMARY}>
          <Search aria-hidden="true" className="size-5" />
          {s.home.findDoctor}
        </Link>
      </PortalCard>
      <details className="group rounded-card border border-line bg-surface shadow-card">
        <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 px-4 font-semibold text-slate-900 [&::-webkit-details-marker]:hidden">
          <MailQuestion aria-hidden="true" className="size-5 shrink-0 text-brand-700" />
          <span className="flex-1">{s.home.haveInvitation}</span>
          <ChevronRight aria-hidden="true" className="size-5 shrink-0 text-slate-500 transition-transform duration-200 group-open:rotate-90 motion-reduce:transition-none" />
        </summary>
        <p className="px-4 pb-4 text-slate-800">{s.home.howToLink}</p>
      </details>
    </>
  );
}

function Overview({ data }: Readonly<{ data: HomeData }>) {
  const { s } = usePortal();
  const { now } = data;
  const zones = zonesOf(data.links);
  const upcoming = data.groups
    .flatMap((g) => g.appointments.map((a) => ({ a, group: g })))
    .filter(({ a }) => Date.parse(a.session_ends_at) > now)
    .sort((x, y) => Date.parse(x.a.starts_at) - Date.parse(y.a.starts_at));
  const next = upcoming[0];
  const latest = data.prescriptions[0];
  const latestDate =
    latest === undefined ? undefined : portalDate(latest.issued_at, zones.get(latest.clinic_id) ?? DEFAULT_ZONE, s);
  const coming = data.reminders.filter((r) => r.status === "SCHEDULED" && Date.parse(r.due_at) >= now).slice(0, 3);
  const clinic = data.links[0];

  return (
    <>
      {/* M10-P4: the mockup's three quick actions. */}
      <div className="me-tiles">
        <ActionTile href="/portal/find" title={s.home.findDoctor} help={s.home.findHelp} icon={<Search />} lead />
        {latest !== undefined && latestDate !== undefined && (
          <ActionTile
            href={`/portal/prescriptions/${latest.id}`}
            title={s.home.latestPrescription}
            help={s.home.latestHelp(latest.doctor_name, latestDate)}
            icon={<FileText />}
          />
        )}
        <ActionTile href="/portal/assistant" title={s.home.askAssistant} help={s.home.askHelp} icon={<Sparkles />} />
      </div>

      <div className="me-home-grid">
        <div className="me-home-main">
          <PortalCard
            id="next-heading"
            title={s.home.nextAppointment}
            icon={<CalendarDays />}
            highlight
            action={
              <Link href="/portal/appointments" prefetch={false} className={PORTAL_LINK}>
                {s.home.seeAll}
                <ChevronRight aria-hidden="true" className="size-4" />
              </Link>
            }
          >
            {next === undefined ? (
              <div className="me-empty">
                <div className="min-w-0">
                  <p className="font-bold text-slate-900">{s.home.noUpcoming}</p>
                  <p className="text-sm text-slate-700">{s.home.bookHelp}</p>
                </div>
                <Link href="/portal/find" prefetch={false} className="me-portal-button">
                  {s.home.findDoctor}
                </Link>
              </div>
            ) : (
              <>
                <p className="flex items-center gap-1.5 font-semibold text-slate-800">
                  <Building2 aria-hidden="true" className="size-4 shrink-0 text-slate-500" />
                  <span className="min-w-0 [overflow-wrap:anywhere]">{next.group.clinic_name}</span>
                </p>
                <ul>
                  <AppointmentRow a={next.a} zone={next.group.timezone} s={s} />
                </ul>
              </>
            )}
          </PortalCard>

          {latest !== undefined && latestDate !== undefined && (
            <PortalCard
              id="latest-heading"
              title={s.home.latestPrescription}
              icon={<FileText />}
              action={
                <Link href={`/portal/prescriptions/${latest.id}`} prefetch={false} className={PORTAL_LINK}>
                  {s.prescriptions.open}
                  <ChevronRight aria-hidden="true" className="size-4" />
                </Link>
              }
            >
              <div className="me-mint">
                <p className="font-bold text-slate-900 [overflow-wrap:anywhere]">
                  {latest.clinic_name} · {latest.doctor_name}
                </p>
                <p className="text-sm text-slate-700">{s.prescriptions.issued(latestDate)}</p>
              </div>
            </PortalCard>
          )}
        </div>

        <div className="me-home-side">
          {clinic !== undefined && (
            <PortalCard
              id="clinic-heading"
              title={s.home.yourClinic}
              icon={<Building2 />}
              {...(clinic.clinic.phone_e164 === null
                ? {}
                : {
                    action: (
                      <a href={`tel:${clinic.clinic.phone_e164}`} className={PORTAL_LINK}>
                        {s.home.callClinic}
                      </a>
                    ),
                  })}
            >
              <p className="font-bold text-slate-900 [overflow-wrap:anywhere]">{clinic.clinic.name}</p>
              <p className="text-sm text-slate-700 [overflow-wrap:anywhere]">
                {[clinic.clinic.address_line, clinic.clinic.city, clinic.clinic.phone_e164 && formatPhone(clinic.clinic.phone_e164)]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              <p className="text-xs text-slate-600">
                {s.account.linkedHow(
                  clinic.method === "INVITE" ? s.account.byInvite : s.account.byPrescription,
                  portalDate(clinic.linked_at, clinic.clinic.timezone, s),
                )}
              </p>
            </PortalCard>
          )}
          {/* M7e-E1: install the app once, Add to Home Screen on an iPhone, Update when ready. */}
          <AppPromptsGate language={s.lang} />
          {coming.length > 0 && (
            <PortalCard id="coming-heading" title={s.home.upcomingReminders} icon={<BellRing />}>
              <ul>
                {coming.map((r) => (
                  <ReminderRow key={r.id} r={r} zone={zones.get(r.clinic_id) ?? DEFAULT_ZONE} s={s} />
                ))}
              </ul>
            </PortalCard>
          )}
        </div>
      </div>
    </>
  );
}
