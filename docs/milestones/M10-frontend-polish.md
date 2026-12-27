# M10 — Frontend polish

A milestone of small, per-surface phases that bring the shipped product's frontend up to the
redesign the developer prepared in `mediease_redesign_all_portals/` (per-portal HTML and the
dark-mode spec `mediease_dark_mode_design.md`). Design direction, tokens, type, motion, voice and
components are already fixed in `DESIGN.md` and `PRODUCT.md`; this milestone refines and redesigns
surfaces within that system, and adds dark mode.

One issue, one branch and one PR per phase (the recent M9 pattern), the developer merges.

**Done 26 Dec 2026:** every phase below is merged; the last was P5c in PR #115.

## Decisions (developer, 22 Dec 2026)

- **Pricing:** three tiers, prices only (tier contents unchanged). Solo ₹2,000, Clinic ₹3,500,
  Clinic Plus ₹5,000 per month. Top plan is ₹5,000, fixed (no "contact us"). Billing per clinic.
  Monthly, plus a yearly option at 11 months (one month free). Prices are GST-inclusive. The
  14-day free trial is for new clinics.
- **Dark mode** is in scope, done as a foundational theming phase (P2a) so every later phase ships
  light and dark together. The dark-mode spec's palette is adopted, but adapted to this project's
  Tailwind 4 `@theme` tokens in `globals.css`, not the parallel `tailwind.config.js`/`appSurface`
  token set the draft proposes.
- **"Demo" wording** removed from the shipped UI. The only user-visible instance is the ops
  account name "MediEase Ops (demo)"; it is hardcoded to "MediEase Ops" in the frontend, so
  production seed data is not touched.
- **Collapsible sidebar** on the shared clinic/ops shell (desktop); mobile already collapses.
- **One sign-in entry** with a Patient vs Doctor/Staff split, patient sign-in styled like the
  staff sign-in and reachable from the top of the landing (details at that phase). Staff and
  patient auth stay separate backends; this unifies the entry and presentation only.
- **Landing content** stays as-is except pricing (developer, Q15). No dark-mode on printed
  prescriptions (`@media print` stays light).

## Phases

| Phase | Scope | Status |
|---|---|---|
| P1 | Landing pricing: new prices and the monthly/yearly toggle | ✅ merged 23 Dec 2026 (issue #94, PR #95) |
| P2a | Theming foundation: dark tokens in `@theme`, the Sun/Moon header toggle, an Appearance setting, FOUC guard | ✅ merged 23 Dec 2026 (issue #98, PR #99) |
| P2b | Shared shell: collapsible sidebar (desktop) and the "demo" wording removed | ✅ merged 23 Dec 2026 (issue #100, PR #101) |
| P2c | Ops console rebuilt to `mediease_ops_redesign.html`: every screen, real data, seeded locally | ✅ merged 24 Dec 2026 (issue #102, PR #103) |
| P3 | Sign-in: one entry, patient split styled like staff, reachable from the landing top | ✅ merged 24 Dec 2026 (issue #104, PR #105) |
| P4 | Patient portal rebuilt to `mediease_patient_redesign.html`, dark mode, real data seeded locally (300 KB budget) | ✅ merged 25 Dec 2026 (issue #106, PR #107) |
| P5 | Clinic screens, one PR per role: P5a front desk (with the shared frame), P5b doctor, P5c owner | ✅ merged: P5a 25 Dec 2026 (issue #108, PR #109), P5b 26 Dec 2026 (issue #110, PR #111), P5c 26 Dec 2026 (issue #114, PR #115) |

Per-phase detail is added here when the developer describes each phase.

## P1 — Landing pricing (issue #94)

**Requirement:** FR-LND-01. **Surfaces:** the landing only — rupee prices appear nowhere else
(`settings/plan` shows the clinic's current plan name and trial, the apply flow and the ops plan
control show no figures), confirmed 22 Dec 2026.

**Acceptance criteria**
1. The three cards show ₹2,000 / ₹3,500 / ₹5,000 per month; tier contents (`includes`) unchanged.
2. A Monthly/Yearly segmented toggle switches the price with no JavaScript (CSS `:has()`), default
   Monthly. Yearly shows the year total (monthly × 11) and a per-month equivalent
   (`≈ ₹{total/12}`), with "11 months, one month free" beside the toggle.
3. "GST included" shows under each price; prices are GST-inclusive.
4. The trial note reads "New clinics start with a 14-day free trial, no card needed."; the
   per-card "14-day free trial" badge stays.
5. English and Hindi both updated; the no-commission line and plan names/contents keep their copy.
6. Built in light mode with existing tokens; it inherits dark mode in P2a with no rework.
7. `axe` clean at 1366 px and 360 px; the toggle is keyboard-operable.

**Copy (new strings)**

| Key | English | Hindi |
|---|---|---|
| `note` | New clinics start with a 14-day free trial, no card needed. | नए क्लीनिक 14 दिनों के मुफ़्त ट्रायल के साथ शुरुआत कर सकते हैं। इसके लिए कार्ड की आवश्यकता नहीं है। |
| `billing.monthly` | Monthly | मासिक |
| `billing.yearly` | Yearly | वार्षिक |
| `perYear` | / year | / वर्ष |
| `yearlyNote` | 11 months, one month free | 11 महीने का भुगतान करें, 1 महीना मुफ़्त पाएं |
| `approxPerMonth` | ≈ ₹{amount} / month | लगभग ₹{amount}/महीना |
| `gstIncluded` | GST included | GST शामिल है |

Files: `apps/web/src/lib/i18n/landing.ts` (prices, types, strings), `features/landing/Landing.tsx`
(section), `features/landing/landing-theme.css` (toggle), `features/landing/Landing.test.tsx`.


## M10-P2a — Dark mode foundation (issue #98)

**Requirement:** DESIGN.md §1a, NFR-12 (accessibility). **Scope:** clinic and ops screens only.

**How it works**
- `lib/theme/theme.ts` holds the preference (`mediease-theme-pref` in `localStorage`: light /
  dark / **system**, default system) and the `dark` class on `<html>`; nothing is stored on the
  server. `THEME_SCRIPT` is a nonce'd inline script the clinic and ops layouts render
  (`ThemeScript`) so the class is set before paint — no white flash. `ThemeSync` keeps it right
  on navigation, in another tab, and when the device flips with "system"; it also removes the class
  when leaving for a not-yet-dark surface.
- `globals.css` defines the dark palette under `html.dark` (`@media screen` only, so print
  stays light), redefining the same colour tokens every screen already uses — so screens turn dark
  with **no markup change**. New fill tokens `--color-primary`/`-hover`, `--color-danger-fill`,
  `--color-success-fill` keep white text at AA in both themes.
- The header's Sun↔Moon button (`ThemeToggle`) is the quick switch; the **Appearance** page
  (`/settings/appearance` for staff, `/ops/appearance` for ops) offers all three choices.

**Codemod (light is unchanged; only dark benefits):** `bg-white` → `bg-surface` (88),
`bg-brand-700` → `bg-primary` (41), `hover:bg-brand-800` → `hover:bg-primary-hover` (20),
`bg-danger`/`bg-success` fills → `-fill` tokens, one timeline dot `border-white` →
`border-surface`. Each new value equals the old one in light mode, so light-only pages (landing,
auth, apply, patient) are visually identical.

**Acceptance**
1. On a clinic or ops screen, the Sun/Moon button and the Appearance page switch light↔dark; the
   choice persists across reloads and tabs; "system" follows the device.
2. No flash for a dark-mode user on first load.
3. Landing, sign-in, apply and patient pages stay light.
4. Printed prescriptions, bills and receipts stay light.
5. `axe` clean at 1366 and 360 px in both themes; text pairs meet AA (see DESIGN.md §1a).

**Not here (next phases):** the landing/auth/apply/patient surfaces go dark when each is
redesigned (P3, P4); the ops redesign and collapsible sidebar are P2b.


## M10-P2b — Collapsible sidebar and no "demo" (issue #100)

**Requirement:** DESIGN.md, FR-UX-04. **Scope:** the shared clinic/ops shell. Stacked on #98.

- **Collapsible sidebar (desktop).** The hide/show control (`SidebarToggle`) sits in the sidebar
  head, to the right of the logo, from `lg` up. Collapsed, the column becomes a 4rem rail: the
  emblem, which is the "Show the sidebar" button and turns into the panel icon on hover or
  keyboard focus, and below it the links as icons (names on hover and for screen readers, a thin
  divider between groups, waiting counts on the icon's corner) (developer, 23 Dec 2026). On the
  rail, pointing at or tabbing to a link shows its name in a bubble to the right
  (`RailTooltip.tsx`, `position: fixed` so the rail never clips it); the empty space has the
  left-right resize cursor, turns the emblem into the panel icon, and opens the sidebar on a click.
  The choice is per device (`mediease-sidebar` in
  `localStorage`, `lib/shell/sidebar.ts`), set before paint by `SidebarScript` so a collapsed
  sidebar never flashes open — the same no-flash pattern as the theme. `features/shell/sidebar.css`
  (imported by `Shell` only, so the patient pages never load it) narrows the
  `.app-sidebar` column under `html.sidebar-collapsed` at `lg`. Below `lg` nothing
  changes: the column is already hidden and the "Menu" button opens the off-canvas drawer.
- **No "demo" in the shipped UI.** The platform-ops account is stored as "MediEase Ops (demo)";
  the shell strips a trailing "(demo)" from the displayed name (`shownName` in `Shell.tsx`), so
  it reads "MediEase Ops" without changing production data. This was the only user-visible "demo".

**Deferred to P2c:** the ops console's grouped nav, the sidebar footer profile card, and the rest
of `mediease_ops_redesign.html`; the mockup's nav count badges and global clinic search are
new features and get their own items.



## M10-P2c — Ops console rebuilt to the mockup (issue #102)

**Requirement:** DESIGN.md, FR-UX-04, FR-OPS-03, NFR-10 (accessibility), NFR-02 (portal budget).
**Source of truth:** `.exports/mediease_redesign_all_portals/mediease_ops_redesign.html` (local,
not committed). Branch `m10/102-ops-redesign`, PR #103.

**Developer direction (24 Dec 2026), replacing the first, frame-only plan:** build every ops
screen exactly as the mockup draws it, a complete rebuild, not a restyle. Every number comes from
the real API; where the local database has nothing to show, the local seed creates it. No "demo"
wording anywhere. Two earlier decisions stand where the mockup differs: the sidebar hide/show
control is in the sidebar (P2b), and the console works in light and dark (P2a).

### Screens, part by part, and their data

**1. Frame (sidebar and header)**
- Sidebar as drawn: a 64 px brand bar (the MediEase logo, not the mockup's placeholder cross, developer 24 Dec 2026; with P2b's hide
  button), nav groups *Clinics* (Clinics, Applications) and *Telemetry* (Clinic usage, Messaging
  costs), plus *Settings* (Appearance, decision D1). Count badges: Clinics = number of clinics
  (`GET /ops/clinics`), Applications = applications waiting (`GET /ops/applications?queue=waiting`).
  Reviewers see only their links, as today.
- Footer: initials avatar, name, role line from the ops roles (D2), the full-width Sign out, and
  "Updated <date, time IST>": when the console last loaded its figures (`generated_at` of
  `GET /ops/clinic-usage`).
- Header: "MediEase Platform" and the *Ops console* pill; the "Jump to clinic by name or slug"
  search (filters the Clinics list as you type, from any page it opens Clinics with the query);
  *Create clinic* (OPS_ADMIN, D3).
- Collapsed rail and phone drawer keep P2b's behaviour.

**2. Clinics (`/ops`)**
- Four KPI tiles: *Active clinics* "N of M" (usage `summary.active_clinics` / `clinics`);
  *Visits (last 4 wks)* with "N Rx · N bills →" (usage `summary.totals`), opens Clinic usage;
  *Applications waiting* (count, "No applications waiting →"), opens Applications; *WhatsApp
  delivery* "N not sent" with "Switched off on N clinics", opens Messaging costs.
- Master and detail (7 / 5 columns). Left: heading, "Newest first · select any clinic…", the
  status segmented filter (All / Active / Suspended) and the plan select; one card per clinic:
  name, status badge, slug, a 4-week visits sparkline, plan pill, visits (4w), Rx, last active,
  delivery badge. Right, sticky: the selected clinic's inspector: name, status, slug, *Full usage
  →*; *Started* and *People*; *Subscription plan* select with *Save plan* (enabled when changed);
  the 4-week visits bar snapshot; the WhatsApp delivery line; *Onboarding steps* (clinic created,
  doctors added, staff invited, patients imported, Yes / No); *Import patients* and *Suspend…* or
  *Reactivate*.
- Data: `GET /ops/clinics` (status, plan, onboarding) joined with `GET /ops/clinic-usage`
  (weeks, staff, last active, health) by clinic id. Plan prices in the select are the current
  ones (Solo ₹2,000, Clinic ₹3,500, Clinic Plus ₹5,000 per month, P1); the mockup's older figures
  are not used.

**3. Import patients and Suspend (dialogs)**
- *Import patients* opens as the mockup's dialog over Clinics (breadcrumb "Clinics > name", CSV
  file, *Check file*, the columns list, *Download a blank template*), running the existing import
  (check, then import). `/ops/clinics/{id}/import` keeps working as a page for direct links.
- *Suspend* as the mockup's dialog: the consequences note, the reason select, the note (required
  for Other), *Go back* / *Suspend the clinic*; the existing API and audit.

**4. Applications (`/ops/applications`)**
- Heading, subtitle, *Create clinic directly*; tabs *Waiting*, *Under review*, *Decided* with
  counts (`GET /ops/applications?queue=…`); the list in the mockup's card style, or its empty state
  ("No applications here." with the queue named). Opening one keeps the existing review page,
  restyled to match.

**5. Clinic usage (`/ops/usage`)**
- Heading and "Updated …" subtitle; *4 / 8 / 12 weeks* (the API's `weeks`), *Refresh*,
  *Download CSV*.
- Five KPI tiles (active clinics, patients registered, visits, prescriptions, bills, for the
  window); the *Visits by week across clinics* grouped bar chart with a legend and the *Peak week*
  chip; the table (clinic, last active, people, visits sparkline and total, prescriptions,
  delivery, *Details*); *Details* expands the clinic's week-by-week table (on MediEase since,
  owners, doctors, front desk, the weeks and an *All time* row) with its own CSV.
- The chart is drawn as SVG by our own component, not Chart.js: no new dependency for one chart,
  and it follows the theme tokens in dark mode.

**6. Messaging costs (`/ops/messaging-costs`)**
- Heading, subtitle, the *Month* picker; three tiles (*Billable total (excl. GST)*, *Delivered
  messages*, *WhatsApp paused* "N clinics" with the not-sent count); the per-clinic table when the
  month has messages, else the mockup's empty state naming the month.

**7. Create clinic (`/ops/clinics/new`)**
- *Back to Clinics*, heading, the three step pills (Clinic, Doctors, Owner invitation); the form
  (8 columns) beside the *Live onboarding preview* (4 columns: name, public link, sample patient
  ID, time zone), updating as you type; *Cancel* / *Create clinic and continue*. Steps 2 and 3 use
  the same frame and controls (the mockup draws step 1 only).

### API and data changes
- `GET /ops/clinic-usage`: per clinic, `health.not_sent` over the requested window (the mockup's
  "not sent in last 4 wks"; `not_sent_7d` stays), and the summary's total of it. Contract,
  generated types, API tests. Counts only, no patient data (spec ops-clinic-usage).
- "WhatsApp switched off on N clinics" = clinics with messages not sent in the window (sending is
  switched off platform-wide by `MESSAGING_PROVIDER=disabled`; there is no per-clinic switch).
- Local seed (`make seed`, `APP_ENV=local` only, synthetic): enough history for every state the
  screens show: four or more clinics with visits, prescriptions and bills across the last 12
  weeks, one suspended clinic, messages not sent, priced WhatsApp messages in the current month,
  and applications in Waiting, Under review and Decided. Idempotent per clinic, like today.

### How it is styled (and why the portal is safe)
- The screens are written with Tailwind utilities, as the mockup is, in a stylesheet of their own:
  `features/ops/ops.css` references the global theme (`@reference`) and generates utilities only
  from the ops and shell sources; the global stylesheet skips those folders (`@source not`). The
  (ops) layout imports it. Verified on 24 Dec 2026 with Tailwind 4.3.3: an ops-only class is
  absent from the global sheet and present in the ops sheet, with `dark:` and `hover:` variants.
- Colours are the theme tokens the mockup's palette maps to (ink = slate-900, borderLight = line,
  inset = surface-muted, tealBrand = brand-700, mintSoft = brand-100, …), so dark mode follows.
- CI's Stack job keeps every `/portal/*` page under 200 KB.

### Acceptance criteria
1. Each screen above matches the mockup at 1366 px: layout, order, sizes, colours, copy (minus
   "demo"), states (selected card, active tab, enabled *Save plan*, expanded *Details*).
2. Every figure comes from the API; with `make seed` locally, every tile, chart, card and table
   shows non-empty data, and the empty states show for empty queues and months.
3. Actions work end to end: search, filters, select a clinic, save a plan, import patients,
   suspend and reactivate (audited), open an application, change the usage window, both CSVs,
   pick a month, create a clinic with the live preview.
4. Roles: a reviewer sees only Clinics and Applications; plan, import, suspend, usage, messaging
   and Create clinic need OPS_ADMIN, as the API already enforces.
5. Light and dark; open and collapsed sidebar; 360 px with the drawer and no sideways scroll.
6. `axe` clean on every ops screen; keyboard reachable; dialogs trap focus and close on Escape.
7. Clinic screens unchanged; every `/portal/*` page under 200 KB.

### Tests
- API: the usage window's not-sent count (unit and integration, tenancy untouched: ops only).
- Web unit: each screen's data mapping (KPIs, cards, inspector, chart series, peak week, tabs,
  tiles), filters and search, dialogs, role gating.
- e2e: one ops journey per screen at 1366 px with `axe` in light and dark, and 360 px.

### Order of work (one commit or more per step, pushed as each lands)
1. The ops stylesheet and the frame (sidebar badges and footer timestamp, header search).
2. Seed data and the usage API's window count.
3. Clinics: KPIs, list, inspector; then the Import and Suspend dialogs.
4. Clinic usage. 5. Applications. 6. Messaging costs. 7. Create clinic.
8. e2e, docs (DATA_MODEL/API/RUNBOOK where touched, CHANGELOG), CI green.

## M10-P3 — One sign-in for staff and patients (issue #104)

**Requirement:** M10 decision "one sign-in entry"; FR-AUTH-07, FR-PRT-01 (separate staff and
patient sessions, ADR-0015, unchanged); FR-LND-01; NFR-02 (patient pages under 200 KB); NFR-10.
**Source of truth:** `.exports/mediease_redesign_all_portals/mediease_unified_signin_redesign.html`
(local, not committed). Screenshots of the mockup beside today's pages:
`.exports/screens/signin/{1440,360}/` (`shoot-signin.sh`). Branch `m10/104-unified-sign-in`.

**Developer decisions (24 Dec 2026):**
1. One address: `/sign-in` is the staff tab, `/sign-in?role=patient` the patient tab.
   `/portal/sign-in` forwards there, keeping `next` and `reason`.
2. The carousel's four drawings from the mockup as small WebP files, only the shown one loaded,
   "MediEase" first and shown on arrival.
3. The carousel stays hidden on phones, as today.
4. *Forgot password?* opens a dialog (the forgot-password pages stay, for direct links).
   *Apply to join MediEase* and *Create an account* link to the real `/apply` and
   `/portal/sign-up` forms, not the mockup's two-field dialogs.
5. Hindi on the patient tab only; the staff tab stays English.
6. The landing's sign-in links open the right tab.
7. The patient sign-up, forgot, reset and verify-email pages move into the same card.

Not copied from the mockup: the white-cross tile (the real `Logo`), the `/sign-in?role=staff`
route label under the form (a designer's note), and arrow keys that move the carousel from
anywhere on the page (here only while focus is in the carousel).

### The page, part by part
- **Page and card:** the mockup's mint page (`#EAF4F0` with two soft radial tints), a 960 px card,
  24 px corners, its shadow; 50/50 from 768 px, the form only below that.
- **Left panel (from 768 px):** `#F2F9F7`; the drawing in a 330 px, 4:3 rounded box; title (20 px,
  800) and line (14 px); round arrow buttons either side; dots (7 px, the current one a 24 px ink
  pill) and a pause/play button. Slides in order: *MediEase*, *Appointments and the queue*,
  *Digital prescriptions*, *Reminders and follow-ups* (today's copy; Hindi on the patient tab from
  the mockup). Moves on every 5.5 s; stops while pointed at or focused, when paused, and never
  moves on its own under `prefers-reduced-motion`. Only the current slide's image is in the page.
- **Right panel:** the logo (links home); the line under it: staff "For clinic staff · Owner,
  Doctor, Front desk & Ops", patient "Your appointments and prescriptions, in one place"; the
  Clinic staff | Patient switch (a segmented control of two links, `aria-current` on the chosen
  one); the fields as drawn (44 px, 12 px corners, labels 14 px semibold), *Forgot password?*
  beside the Password label, the eye button inside the field; the ink *Sign in* button
  (`#172B35`); "or"; the Google button (staff "Sign in with Google", patient "Continue with
  Google", today's flows); the foot line (staff "Are you new? Apply to join MediEase", patient
  "New to MediEase? Create an account").
- **Language pill** above the card's top right, patient tab and patient pages only: today's
  `me_pt_lang` cookie switch, styled as drawn.
- **Forgot password dialog:** the mockup's dialog, posting to the staff or the patient endpoint by
  tab, the email filled in when the sign-in field holds one; Escape and Cancel close it; the answer
  is the same whether the account exists or not, as today.
- **Other pages in the card** (no switch): staff forgot and reset password, invitation, clinic
  chooser; patient sign-up, forgot and reset password, verify email.
- Light only, as decided in P2a.

### Behaviour that does not change
Each tab posts to its own backend, keeps its own `next` checks (`safeStaffNextPath`,
`safePortalNextPath`) and its own `reason` list, and lands where it does today (Today or the
clinic chooser; the portal). Google sign-in keeps its `intent`. No API behaviour changes; the API's
links to the patient sign-in (emails, Google failures) point at `/sign-in?role=patient`.

### Landing
Header "Staff sign in" becomes "Sign in" / "साइन इन" (`/sign-in`), also in the phone menu. The
*For patients* sign-in button and the footer's *Patient sign in* go to `/sign-in?role=patient`;
the footer's *Staff sign in* stays.

### The 200 KB budget on the patient tab
Measured 24 Dec 2026, first visit at 360 px: `/portal/sign-in` 190 KB, staff `/sign-in` 221 KB.
To keep the patient tab under 200 KB:
- The page renders only the chosen tab's form, so the patient tab does not carry the staff form.
  Step 1 measures this; if Next.js still sends both, the forms load with `next/dynamic`.
- The carousel is loaded only from 768 px, so phones download neither its code nor its drawings.
- The drawings are 660 px WebP, 13-17 KB each (from about 1 MB PNGs), loaded one at a time.
- **Open, the font:** the mockup uses Manrope on both tabs. Manrope is 25 KB, and the patient
  tab at 360 px would come to about 218 KB with it, about 193 KB without it. Proposed: Manrope
  from 768 px only (not preloaded, so phones never download it), the system font below that, as
  on every patient page today. Awaiting the developer.
CI measures `/sign-in?role=patient` and the moved `/portal/*` pages at 360 px, like every patient
page.

**Built (24 Dec 2026):** the patient tab is rendered by the portal's sign-in page through a proxy
rewrite, so it carries only the portal's layout and its own form. At 360 px it is 198,883 bytes
locally; `/portal/account` is 204,130 (`main`: 204,257). Two things pushed shared portal pages past
200 KB in CI and were undone: the tab's words in `portalStrings` (now `lib/i18n/sign-in.ts`), and a
lazy-loaded Forgot password dialog, which made Turbopack regroup the chunks every portal page
shares (the dialog is now imported directly). The portal's shell no longer imports the language
switch (`language-cookie.ts`).

### Acceptance criteria
1. Both tabs, the dialog and the other pages match the mockup at 1440 and 360 px, apart from the
   exceptions listed above.
2. Staff and patient sign-in, Google, forgot password and the reasons work as today on each tab;
   `/portal/sign-in?next=…&reason=…` arrives at the patient tab with both kept.
3. The patient tab and the moved patient pages are under 200 KB at 360 px.
4. `axe` clean at 1366 and 360 px; the switch, carousel controls and dialog work by keyboard; the
   dialog traps focus and closes on Escape; the carousel can be paused (WCAG 2.2.2).
5. The landing's links open the right tab, in English and Hindi.

### Tests
- Web unit: the tab chosen from `?role`, each tab's form, copy and Google intent; the
  `/portal/sign-in` forward with `next` and `reason`; the carousel (order, MediEase first, one
  image, pause, reduced motion); the dialog's endpoint per tab; the landing links.
- API: the patient sign-in links in emails and Google failures.
- e2e: both tabs at 1366 and 360 px with `axe`; the NFR-02 weights; the journeys that use
  `/portal/sign-in` keep passing through the forward.

### Order of work (one commit or more per step)
1. The card, the switch and both forms on `/sign-in`; measure the patient tab's weight.
2. The carousel with the four WebP drawings.
3. The forgot-password dialog.
4. `/portal/sign-in` forward; the API and web links to it; the landing links.
5. The other staff and patient pages in the card.
6. e2e, docs (CHANGELOG, TASKS), CI green.

## M10-P4 — Patient portal rebuilt to the mockup (issue #106)

**Requirement:** DESIGN.md; FR-PRT-03, 04, 05, 07 (the portal screens); billing R52 (the portal's
bills); NFR-02 (patient page weight, amended below); NFR-10 (accessibility). **Source of truth:**
`.exports/mediease_redesign_all_portals/mediease_patient_redesign.html` (local, not committed).
Screenshots of the mockup beside today's portal: `.exports/screens/portal/{1440,360}/`
(`shoot-portal.sh`). Branch `m10/106-patient-portal`.

**Developer decisions (24 Dec 2026):**
1. Phones keep today's bottom tab bar; from 768 px the mockup's left sidebar replaces the top tabs.
2. The local seed gets a linked patient account with visits, prescriptions, bills, reminders and
   notifications, as P2c did for ops.
3. The bills list shows how each bill was paid: the method's name only (Cash, UPI, Card).
4. The booking request form and the notifications stay pages of their own (restyled), not the
   mockup's dialog and side sheet.
5. Patient pages get dark mode, like the clinic and ops screens.
6. Manrope from 768 px only, never preloaded; the system font on phones (as on the patient tab).
7. The real logo; none of the mockup's sample data ("Demo Tablet T", "5 verified doctors").
8. **NFR-02 amended:** every patient page under 300 KB on a first visit, loading in under 2 s on
   4G (was 200 KB on 3G). Indian 4G runs at about 18-20 Mbps and 5G at about 150-200 Mbps, where
   300 KB takes about 0.5 s; the limit stays in CI so an accidental increase still fails.

### Screens, part by part, and their data
**Frame (from 768 px):** the mockup's 256 px white sidebar: the logo; groups *My care* (Home,
Appointments, Medicines, Prescriptions & bills), *Discover & help* (Find a doctor, Assistant) and
*Settings* (Account); at its foot the initials, the name, "Patient · <code>" (the first linked
record's code) and Sign out. The header: "MediEase for patients" and the *Patient* pill, the
language switch, *Find a doctor*, the light/dark switch and the bell with its unread count
(`/portal/notifications/summary`). Count badges: Appointments = upcoming appointments,
Prescriptions & bills = prescriptions not yet opened, when the API already says so; otherwise no
badge (no counts invented). Below 768 px: today's header and bottom tab bar, restyled.

**Home:** "Hello, <name>" and the first linked clinic with the patient code; three quick-action
tiles (Find a doctor, Latest prescription, Ask the assistant); *Next appointment* (or the empty
state with Find a doctor); *Latest prescription* with its clinic, doctor, date and first medicine,
and its bill's state when linked; *Your clinic* (name, address, phone, *Call clinic*, "Linked …
since"); the install card (today's prompt, in the mockup's style). Today's "Confirm your email" and
"Have an invitation?" cards stay, in the same style. An account with no linked records sees the
empty states.

**Appointments:** title, the clinic's phone, *Book appointment* (to Find a doctor); *Past
appointments (N)* with day, token, session, doctor and status; *Reminders (N)* with their delivery
state. Upcoming ones on top when there are any.

**Medicines:** the *Today | Courses* tabs over today's medicine plan and dose marks (unchanged
behaviour, M6b-P3); the "only you can see this" line and *Contact your clinic*.

**Prescriptions & bills:** a list of prescriptions and of bills (number, date, total, *Paid* /
*Due ₹…* / *Cancelled*, the payment methods, *PDF*) beside a reader for the chosen prescription
(clinic, doctor and registration, date, medicines, advice tiles, next visit, *Download PDF*).
On a phone the list, then the reader on its own page as today (`/portal/prescriptions/[id]`).

**Find a doctor, Assistant, Account, Notifications, Request:** today's screens in the mockup's
cards, type and colours (the emergency notice, the search, the doctor cards; the assistant's
context and prompts beside the chat; the profile, times of day and linked clinics with *Unlink*;
the light/dark choice on Account).

### API and data changes
- `GET /api/v1/portal/bills` gains `payment_modes`: the distinct methods of the bill's payments
  that are not voided (`CASH`, `UPI`, `CARD`), in the order first used; refunds left out. Contract
  minor bump, generated types, unit and integration tests (tenancy and portal scope unchanged).
- Local seed (`make seed`, `APP_ENV=local` only, synthetic; built 24 Dec 2026, `seed_portal.py`):
  `gulmohar-family-clinic` through the clinic importer, with a verified patient login
  (`patient@mediease.example`, the demo password) linked to *Neha Kapoor*: five past visits,
  each prescribed and billed (Cash, UPI, Cash + UPI, Card, and one still due), a follow-up and an
  upcoming appointment, and her app's notices. The importer writes completed visits only, so
  the portal shows no missed visit. Idempotent; RUNBOOK §1 lists the account.

### Dark mode on patient pages
The portal's layouts add `ThemeScript` (no flash) and `ThemeSync`; the header switch and the
Account page's choice use `useTheme`, as the clinic and ops screens do. The dark tokens already
reach patient pages through the shared stylesheet. Printed prescriptions stay light. The
signed-out pages (sign-in, the prescription link, the clinic pages) follow the saved choice too.

### How it is styled
As P2c did for ops: the portal's own stylesheet (`features/portal/portal.css`), loaded by the
portal's layouts only, with the mockup's palette mapped to the theme tokens so dark mode follows.

### Acceptance criteria
1. Each screen matches the mockup at 1440 px (sidebar layout) and keeps the bottom tabs at 360 px,
   apart from the exceptions above, in light and dark.
2. Every figure comes from the API; with `make seed` the seeded patient sees non-empty Home,
   Appointments, Medicines, Prescriptions & bills and Notifications; a new account sees the empty
   states.
3. Bills show *Paid*, *Due* or *Cancelled* and their payment methods; the receipt PDF still opens.
4. Everything that works today still works: booking requests, dose marks, linking and unlinking,
   the assistant, language, notifications, the install prompt.
5. `axe` clean at 1366 and 360 px in light and dark; keyboard reachable; no sideways scroll.
6. Every patient page under 300 KB on a first visit at 360 px (CI).

### Tests
- API: `payment_modes` (several methods, a voided payment, a refund, no payment), portal scope.
- Seed: the patient account and its records, idempotent (integration).
- Web unit: the sidebar and its badges, each screen's mapping, bill states and methods, the theme
  switch.
- e2e: one journey per screen with the seeded patient at 1366 and 360 px, light and dark, `axe`,
  and the weights.

**Built (24 Dec 2026):** steps 1-8 on the branch, each pushed. Not done in this phase: dark mode
on the signed-out patient pages (sign-in, the prescription link, the clinic pages), whose card
keeps its own light colours; the sidebar's count badges, since no endpoint gives those counts;
the mockup's *Paid* chip on the latest prescription, since a prescription carries no link to its
bill; and a missed visit in the seed, since the importer writes completed visits only.

### Order of work (one commit or more per step)
1. NFR-02 at 300 KB: the PRD, ARCHITECTURE, AGENTS, apps/web/CLAUDE.md, the e2e limits.
2. Seed the linked patient; `payment_modes` in the API and contract.
3. The portal stylesheet, the frame (sidebar from 768 px, header) and dark mode.
4. Home. 5. Appointments. 6. Medicines. 7. Prescriptions & bills.
8. Find a doctor, Assistant, Account, Notifications, Request.
9. e2e, screenshots at 1440 and 360 for review, docs (CHANGELOG, TASKS), CI green.


## M10-P5a — Front desk screens and the clinic frame (issue #108)

**Requirement:** DESIGN.md; FR-UX-04, FR-UX-05 (role workspaces), FR-QUE-01, FR-PAT-04, FR-REM-07,
FR-BIL-03-05; NFR-10. **Source of truth:**
`.exports/mediease_redesign_all_portals/mediease_front_desk_redesign.html` (local, not
committed). Screenshots of the mockup beside today's screens: `.exports/screens/clinic-desk/` (`ROLE=desk
shoot-clinic.sh`). Branch `m10/108-front-desk`. P5 is three PRs, one per role: P5a front desk
(with the clinic frame every role shares), P5b doctor, P5c owner (developer, 25 Dec 2026).

**Developer decisions (25 Dec 2026):**
1. The local seed gets the history every front desk screen needs (D1).
2. The clinic frame takes the mockup's header and the profile card at the sidebar's foot, for all
   three roles; the light/dark switch stays in the header, as on ops (D2).
3. The sidebar's counts come from a small new endpoint (D3).
4. *Patients* lists the patients seen in the last 7 days, by doctor; anyone seen longer ago is
   found with the search, as today (D4).
5. Phones keep today's menu drawer and layouts (D5).
6. The real logo; none of the mockup's sample names or figures (D6).

### Screens, part by part, and their data
**Frame (all clinic roles):** the header becomes the clinic's name and role pill, the patient search
in the middle ("Find a patient: phone, code or name…", `/` focuses it), *Register patient* as the
main button (front desk and owner, who may register), the light/dark switch and the bell. The
person and *Sign out* leave the header for a profile card at the sidebar's foot (initials, name,
"<role> · <clinic>", Sign out), with today's date and the clinic's time zone under it, as on ops.
The sidebar's groups stay as they are; Appearance stays under Settings. Count badges: Queue (today's
appointments still to come), Booking requests (open), Follow-ups (due), Dues (the total, in
rupees, rounded: "₹4k"), from `GET /api/v1/clinic/counts` (D3). Phones keep the drawer (D5).

**Today:** the title with the date, role and clinic; three quick actions (Register a patient, Book
an appointment with the number of open sessions, Add a walk-in); the five status figures as cards;
*Next up* (or "No one is waiting" with *Book an appointment*); *Today's sessions* with each
session's doctor, state and counts and *View queue*; *Follow-ups and messages* (due follow-ups,
messages failed today); *Pending dues* (the total, how many patients across how many bills); the
install card. All from `GET /api/v1/dashboard/today`, plus the dues figures it lacks (below).

**Queue:** the title, date and doctor; *Add walk-in* and *Book*; a doctor picker beside the day
steps; each session a card side by side, with its rows as today.

**Patients:** the search on top; under it the patients seen in the last 7 days, grouped by doctor,
each a card with name, code, the next follow-up or the amount due (D4). Older patients come from
the search, as today. New endpoint `GET /api/v1/patients/recent?days=7`.

**Booking requests, Follow-ups, Bills, Dues, Collection, Assistant, Notifications:** today's
behaviour in the mockup's cards and tables (Bills as a table with number, date, patient, doctor,
total, balance and state; Dues by patient with their totals; Collection with its totals by
method and doctor).

**Dialogs:** *Book*, *Register patient* and *Add walk-in* stay today's drawers and dialog, in the
mockup's style.

### API and data changes
- `GET /api/v1/clinic/counts` (any member): `{queue_remaining, booking_requests_open,
  follow_ups_due, dues_paise}` for the caller's clinic, each the same figure its own screen shows.
  Counts only; tenant-scoped; contract minor bump; unit, integration and tenancy tests.
- `GET /api/v1/patients/recent?days=1-30` (`PATIENTS_MANAGE` or `CLINICAL_VIEW`, as the patient
  list): patients with a visit in the window, grouped by the visit's doctor, newest first, each
  with code, last visit, the next pending follow-up and the balance due. At most 50 per doctor.
- `GET /api/v1/dashboard/today` gains `dues_patients` and `dues_bills` beside its dues total, if
  it lacks them.
- Local seed (`make seed`, `APP_ENV=local` only, synthetic): `sample-clinic` gets about six weeks
  of history through the clinic importer's rules (visits, prescriptions, bills paid and due,
  follow-ups due), patients seen this week, and bookings across today's sessions with some arrived
  and some seen, so every screen shows data. Idempotent.

### How it is styled
Clinic screens have no 200 KB limit, but they share the global stylesheet with patient pages. As
in P4, new looks go in plain CSS loaded by the clinic layout (`features/shell/clinic.css`), not in
new Tailwind utilities.

### Acceptance criteria
1. Each front desk screen matches the mockup at 1440 px, apart from the exceptions above, in light
   and dark; phones keep today's drawer and layouts.
2. Every figure comes from the API; with `make seed` every tile, badge, card and table has data.
3. Everything that works today still works: booking, walk-ins, the queue's moves, registering,
   bills, payments, dues, collection, follow-ups, booking requests, the assistant.
4. The doctor's and owner's screens keep working in the new frame (P5b and P5c redesign them).
5. `axe` clean at 1366 and 360 px in light and dark; every patient page still under 300 KB.

### Tests
- API: the counts (each matches its screen's figure), the recent list (window, grouping, scope),
  the seed (integration, idempotent).
- Web unit: the frame (header, profile card, badges), Today's cards, Patients' groups.
- e2e: one front desk journey per screen with the seeded clinic at 1366 and 360 px, light and dark.

**Built (25 Dec 2026):** steps 1-9 on the branch, each pushed (PR #109). Where it departs from the
mockup or the plan above:
- Queue sessions are stacked at full width. Side by side, each session's rows wrapped even at
  1920 px. Each session on Today links to `/queue?doctor=<id>`, which opens the queue on that
  doctor.
- Notifications keep two labelled groups (*In the app*, *Pop-up alerts*) laid out as columns,
  rather than one table, so each switch keeps its accessible name.
- Today's quick actions sit under the title, not beside it, so the title keeps its line at 1366 px.
- *Book* and *Register patient* open as a centred, rounded sheet instead of a side drawer
  (developer, 25 Dec 2026); Book's times are two per row from 640 px so the sheet does not scroll.
  The bell's list stays on the right, inset with rounded corners.
- The bell's count is in the brand colour, not red, as the sidebar's badges.
- The assistant fills the window: the conversation scrolls inside it and the input stays at the
  foot (developer, 25 Dec 2026).
- Phone table cards took a hard-coded white background, unreadable in dark mode; they now use the
  theme's surface (found by the e2e journey).

### Order of work (one commit or more per step)
1. Seed `sample-clinic`'s history.
2. `GET /api/v1/clinic/counts`, `GET /api/v1/patients/recent`, the dashboard's dues figures.
3. The clinic frame: header, profile card, badges.
4. Today. 5. Queue. 6. Patients. 7. Bills, Dues, Collection.
8. Booking requests, Follow-ups, Assistant, Notifications, the dialogs.
9. e2e, screenshots at 1440 and 360 for review, docs (CHANGELOG, TASKS), CI green.

## M10-P5b — The doctor's screens (issue #110)

**Requirement:** DESIGN.md; FR-UX-02, FR-UX-04, FR-UX-06 (the doctor's workspace), FR-QUE-01,
FR-VIS-01-05 (the consultation), FR-RX-01-04, FR-REM-07; NFR-10. **Source of truth:**
`.exports/mediease_redesign_all_portals/mediease_doctor_redesign.html` (local, not committed).
Screenshots of the mockup beside today's screens: `.exports/screens/clinic-doctor/`
(`ROLE=doctor shoot-clinic.sh`). Branch `m10/110-doctor`. Builds on P5a's frame, which the
doctor already has: the header search, *Register patient* (a doctor has `PATIENTS_MANAGE`), the
profile card, the My queue and My follow-ups badges.

### What is already there
Comparing the screenshots at 1440 px with the seeded doctor:
- **Queue, My follow-ups, My schedule, My bills, Notifications** already match the mockup in
  P5a's styles: the same cards, tables and filters. They need the mockup's spacing only.
- **Today** already has the quick actions, the five status figures, *Next up*, *Your sessions*
  with *View queue*, *Follow-ups and messages* and the install card.
- **My patients** is already a table of the doctor's patients, latest visit first.
- **Consultation** already has the notes, vitals, prescription, advice, follow-up, reports and
  addenda; its layout is today's single column of forms.

### Screens, part by part, and their data
**Frame:** as P5a. The mockup's sidebar has a *Consultation* item and a count on My patients;
see questions Q1 and Q2. The sidebar's groups stay as they are (as P5a).

**Today:** the *Today | Last 7 days* switch moves beside the title. The quick actions carry the
doctor's figures: *Open my queue* "N sessions · M tokens" (from `sessions`), *My patients* "N
patients seen" (new `total` on `GET /api/v1/my-patients`), *My follow-ups* "N overdue to call"
(`follow_ups_pending`). *Follow-ups and messages* as the mockup's row (the count and a chevron).
New: a *Last consultation* card under it, the doctor's most recently completed visit (first name,
code, when, Completed or Locked, *Open*), from a new `last_consultation` on
`GET /api/v1/dashboard/today` for the doctor's scope (Q3).

**Queue:** as P5a: the title, date and doctor, *Add walk-in* and *Book*, the day steps, session
cards. The doctor sees their own day (D27): the mockup's doctor picker is not added (Q4).

**My patients:** the search moves beside the title with *Register*; the subtitle carries the
total; each row gains an *Open* button for the record (the name stays a link).

**Consultation:** two columns from 1024 px, as the mockup:
- *Left:* *Earlier visits* as cards (date, complaint, diagnosis; the current one marked), then
  *Messages consent*: what the patient allowed and when, and "Call the patient on <phone> if a
  message that did not arrive mattered" (Q6). The patient's data is already on the page.
- *Right, while open:* today's forms (notes, vitals, prescription, advice and follow-up) in the
  mockup's cards, unchanged in behaviour and keyboard use.
- *Right, once issued or locked:* *Clinical notes and vitals* as read-only tiles; *Prescription
  issued* as a highlighted card with Print and Revise, the medicines, chips for the follow-up date
  and its reminder's state (Sent, Failed, Scheduled), and the patient's link with *Copy link*,
  how often it was opened and its expiry (Q5); then *Addenda* beside *Reports*.
- The header: initials, name, code, the state pill, age, sex, reading language, phone, date of
  birth, *Back to the queue*, and *Complete visit* while open.

**Follow-ups, Schedule, Bills, Assistant, Notifications:** P5a's styles. The assistant gains
the mockup's quick prompts as chips above the message box (Q7).

**Dialogs:** *Register patient*, *Add walk-in*, *Book* and the bell as in P5a.

### API and data changes
- `GET /api/v1/my-patients` gains `total` (the count the list would have without `limit` and
  `offset`). Same permission and scope; contract minor bump.
- `GET /api/v1/dashboard/today` gains `last_consultation` for the doctor's scope (null for the
  clinic's scope and when there is none): the latest completed visit by when it started,
  `{visit_id, patient_code, patient_first_name, completed_at, locked}`. First name and code only,
  like *Next up*; no complaint or diagnosis (Q3). Contract 0.58.0.
- Local seed (`make seed`, `APP_ENV=local`): the sample doctor gets one consultation completed
  more than 24 hours ago (so locked) with an issued prescription, a follow-up whose reminder
  failed and an addendum, so the locked view shows each part. Idempotent.

### How it is styled
As P5a: plain CSS loaded by the clinic layout (`features/visits/consultation.css`, plus the
existing `today.css` and `patients.css`), not new Tailwind utilities, so patient pages stay under
300 KB.

### Questions for the developer
Answered 25 Dec 2026: the recommendation for each (developer).
- **Q1, Consultation in the sidebar.** There is no single consultation to link to. Recommended:
  leave it out; the queue's *Open* and Today's *Last consultation* reach it. Alternative: a
  *Consultation* item that opens the visit now with the doctor, hidden when there is none.
- **Q2, a count on My patients.** P5a's badges mark work waiting (still to see, due, owed).
  Recommended: no badge; the total sits in the quick action and the page's subtitle.
- **Q3, Last consultation on Today.** The mockup shows the diagnosis. Today carries no clinical
  content (first names and codes only), since it is often on a shared screen. Recommended: first
  name, code, when and state, with *Open*; the diagnosis is one click away.
- **Q4, the doctor picker on the queue.** D27 gives a doctor their own day. Recommended: keep it;
  no picker for the doctor.
- **Q5, "Opened 4 times" on the patient link.** Recommended: leave it out (no count exists).
  *Corrected in step 1:* the consultation already shows "Opened N times · valid until …", so it
  stays as it is; nothing is added or removed.
- **Q6, Messages consent on the consultation.** Recommended: show it, read-only, from the patient
  record the page already loads; changing it stays on the patient's profile.
- **Q7, quick prompts on the assistant.** The mockup has three: "Show today's queue", "List my
  overdue follow-ups", "What is my weekly schedule?". Recommended: add them as chips that fill the
  message box, keeping only those the assistant can answer today (checked in step 7).

### Acceptance criteria
1. Each doctor screen matches the mockup at 1440 px, apart from the answers above, in light and
   dark; phones keep today's drawer and layouts.
2. Every figure comes from the API; with `make seed` every card has data, including a locked
   consultation.
3. Everything that works today still works: the queue's moves, starting, writing and issuing a
   consultation with the keyboard, revising, printing, the patient link, addenda, reports,
   follow-ups, bills, the assistant.
4. The front desk's and owner's screens are unchanged.
5. `axe` clean at 1366 and 360 px in light and dark; every patient page still under 300 KB.

### Tests
- API: `total` (with `q`, `limit` and `offset`), `last_consultation` (the doctor's latest, null
  for the clinic scope and with none, another doctor's never), tenancy; the seed (idempotent).
- Web unit: Today's quick-action figures and *Last consultation*, My patients' total, the
  consultation's columns, the issued view's chips and consent card.
- e2e: one doctor journey per screen with the seeded doctor at 1366 and 360 px, light and dark;
  the consultation keyboard journey still passes.

### Order of work (one commit or more per step)
1. Seed the doctor's locked consultation.
2. `total` on My patients, `last_consultation` on Today, the contract.
3. Today. 4. My patients. 5. Consultation: the columns, earlier visits, consent.
6. Consultation: the issued and locked view.
7. Queue, Follow-ups, Schedule, Bills, Assistant, Notifications: the mockup's spacing.
8. e2e, screenshots at 1440 and 360 for review, docs (CHANGELOG, TASKS), CI green.

**Built (26 Dec 2026):** steps 1-8 on the branch, each pushed (PR #111). Where it departs from the
mockup or the plan above, besides the answers to Q1-Q7:
- The phone is not in the consultation's header. The web guide shows phones masked except where
  staff must dial them, so the full number is only in *Messages consent*'s call link.
- *Earlier visits* lists the earlier visits; the mockup also lists the current one, which the
  right column already shows.
- Today's follow-up count in the doctor's view is now the doctor's own. It counted the clinic's,
  so it disagreed with the doctor's badge and *My follow-ups* list.
- *My bills* drops the Doctor column for a doctor only (the API gives them only their own); a
  practising owner sees the clinic's bills and keeps it.
- The assistant offers one prompt, "Show today's queue": it has no tool for follow-ups or the
  weekly schedule (Q7).
- While a visit is open its forms keep their look: they were already the mockup's cards.
- The follow-up reminder chip keeps its shape: it is shared with the patient profile.
- Queue, My follow-ups, My schedule and Notifications needed no change after P5a.

## M10-P5c — The owner's screens (issue #114)

**Requirement:** DESIGN.md; FR-UX-01, FR-UX-04, FR-UX-05 (the owner's workspace), FR-BIL-03-05,
FR-AUD-03; NFR-10. **Source of truth:**
`.exports/mediease_redesign_all_portals/mediease_owner_redesign.html` (local, not committed).
Screenshots of the mockup beside today's screens: `.exports/screens/clinic-owner/` (`ROLE=owner
shoot-clinic.sh`). Branch `m10/114-owner`. Builds on P5a's frame, which the owner already has.
A practising owner's Doctor workspace is P5b's and does not change.

### What is already there
Comparing the screenshots at 1440 px with the seeded owner:
- Every page the mockup shows exists, in P5a's styles: Today, Queue, Booking requests, Patients,
  Follow-ups, Bills, Dues, Collection, Team, Schedule, Fees, Directory, Plan, Audit log, the
  assistant and Notifications.
- The difference is mostly **navigation**: the owner's sidebar has 15 links in five groups; the
  mockup has six hubs, each hub's pages as tabs at the top of the page.

### Screens, part by part, and their data
**Sidebar (owner only, Q1):** Today; *Queue & Requests* (Queue, Booking requests); *Patients &
Follow-ups* (Pending follow-ups, Patient directory); *Billing* (Bills, Dues, Collection); *Clinic &
Team* (Team, Schedule, Fees, Directory, Plan, Audit log, Notifications, Appearance); Assistant.
Badges as the mockup: Queue & Requests the queue still to see, Patients & Follow-ups the
follow-ups due, Billing the dues ("₹4k due"), from `GET /clinic/counts` as today.

**Hub tabs:** a row of links styled as tabs above each hub's page, the current one marked
(`aria-current="page"`). Each tab keeps its own URL, so links, bookmarks, Back and the browser
journeys work as now. The counts the mockup puts in tab names come from what the page already
has: *Booking requests (N)*, *Pending follow-ups (N)*, *Dues (₹N)*, *Team (N)*.

**Today:** the quick actions in the mockup's order (*See the queue* first: open sessions and the
booking mode; *Invite someone*; *Schedule settings*). *Follow-ups and messages* with three
figures: follow-ups due, requests answered in time (30 days), messages failed today, and the line
on requests that expired. *Pending dues* and *Team* as two tiles side by side (Team: members and
invitations open) instead of the Team card (Q4).

**Queue & Requests, Patients & Follow-ups, Billing:** today's pages under their tabs. Follow-ups
keeps its doctor filter; the mockup's reminder filter is Q3.

**Clinic & Team:** Team, Schedule, Fees, Directory, Plan, Audit log and Notifications under their
tabs, in the mockup's cards; behaviour unchanged. *Invite someone* opens as a centred dialog, as
*Register patient* does (Q6).

**Assistant:** the quick prompts as P5b (Q5).

### API and data changes
- None expected: every figure comes from an endpoint the pages already call (`/clinic/counts`,
  `/dashboard/today`, the team list).
- Local seed: step 1 checks that every owner card has data with `make seed` (an open booking
  request, an open invitation, fees, a directory profile) and adds what is missing, synthetic and
  idempotent, as P5a and P5b did.

### How it is styled
As P5a and P5b: plain CSS loaded by the clinic layout, not new Tailwind utilities, so patient
pages stay under 300 KB.

### Questions for the developer
Answered 26 Dec 2026: the recommendation for each (developer).
- **Q1, six hubs in the owner's sidebar.** Recommended: yes, for the owner only, with tabs that
  keep each page's URL. The front desk keeps its P5a sidebar and the doctor their P5b one. Phones'
  drawer shows the same six hubs. Appearance becomes the last tab of *Clinic & Team* (the mockup
  has no place for it; the light/dark switch stays in the header).
- **Q2, the tab counts.** The mockup puts counts in tab names (*Team (4)*, *Dues (₹4,000)*).
  Recommended: yes, from figures the frame already loads; a count still loading shows no number.
- **Q3, the follow-ups reminder filter** (All, Failed, No consent, None). The API filters by
  doctor only, and the list is paged, so filtering in the browser would miss rows. Recommended:
  leave it out of P5c; it needs a `reminder` filter on `GET /follow-ups/pending`, better as its own
  change if wanted.
- **Q4, Team on Today.** Recommended: the mockup's tile (members, invitations open) beside
  Pending dues, replacing the Team card.
- **Q5, the assistant's prompts.** The mockup has four: "Show today's queue and sessions", "Who
  has pending follow-ups?", "Show unpaid dues summary", "Who is on the clinic team?". It has tools
  for the queue and sessions only. Recommended: as P5b, only "Show today's queue".
- **Q6, Invite someone.** Recommended: a centred dialog with rounded corners, as Book and
  Register patient, instead of the side drawer.
- **Q7, the bell.** The mockup's list sums up alerts and names the patients ("Anjali Gupta, Neha
  Kapoor… have overdue follow-ups"). Recommended: keep today's bell, which lists one event per
  notification; summaries would be a new notification kind.

### Acceptance criteria
1. Each owner screen matches the mockup at 1440 px, apart from the answers above, in light and
   dark; phones keep the drawer, with the six hubs.
2. Every figure comes from the API; with `make seed` every card has data.
3. Everything that works today still works, at the same URLs: inviting, changing roles,
   schedules, leave, fees, the directory, the plan, the audit log, bills, dues, collection,
   follow-ups, booking requests, the queue.
4. The front desk's and the doctor's screens and sidebars are unchanged.
5. `axe` clean at 1366 and 360 px in light and dark; every patient page still under 300 KB.

### Tests
- Web unit: the owner's hubs and tabs (current tab, counts, other roles unchanged), Today's
  figures and tiles, the invite dialog.
- e2e: one owner journey per hub with the seeded clinic at 1366 and 360 px, light and dark; every
  existing journey that signs in as the owner (the audit log's among them) still passes.

### Order of work (one commit or more per step)
1. Check and complete the seed for the owner's cards.
2. The owner's sidebar hubs and the hub tabs.
3. Today.
4. Queue & Requests, Patients & Follow-ups, Billing under their tabs.
5. Clinic & Team: Team (and the invite dialog), Schedule, Fees.
6. Clinic & Team: Directory, Plan, Audit log, Notifications, Appearance; the assistant.
7. e2e, screenshots at 1440 and 360 for review, docs (CHANGELOG, TASKS), CI green.

**Built (26 Dec 2026):** steps 1-7 on the branch, each pushed (PR #115). Where it departs from the
mockup or the plan above, besides the answers to Q1-Q7:
- The developer asked for four changes while it was built:
  - *Patients* and *Follow-ups* are two plain sidebar links, not one hub with tabs, because the
    two did not fit on one line.
  - With the sidebar collapsed, the dues badge ("₹4k") covered the Billing icon; it is now a dot.
  - The trial notice is a floating notice with a *Dismiss* button and a blue line that runs for
    12 seconds and closes it. It pauses while hovered or focused (WCAG 2.2.1), does not slide
    when the system asks for reduced motion, sits at the bottom on phones, and once closed stays
    closed for the browser session.
  - The audit log's *Details* read in words: doctor and member IDs become names (from the
    doctors and staff lists), other IDs are hidden, and statuses read "Booked → Arrived" or "Was
    booked". The CSV export keeps the raw details.
- "Answered in time" shows "–" when no requests came in the 30 days, not the mockup's "100%".
- Step 1 added nothing to the seed: booking requests expire within hours, and the mockup itself
  shows "No open requests" and "0 invitations open".
- Steps 4 and 6 needed no code: Queue, Booking requests, Patients, Follow-ups, Bills, Dues,
  Collection, Directory, Plan, Notifications, Appearance and the assistant already matched the
  mockup in P5a's styles. Moving each page's buttons onto the tab row was left out, because the
  pages are shared with the front desk and the doctor.
- Only *Booking requests (N)* and *Dues (₹N)* carry counts. *Team (N)* has none, because the
  frame does not load the team (the Today tile shows it); Follow-ups is no longer a tab.
