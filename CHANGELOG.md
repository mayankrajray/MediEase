# Changelog

All notable changes are recorded here. Format based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow milestones until the
first production release.

## [Unreleased]

### Security
- #96: `pip-audit` ignores pillow `CVE-2026-137940` (no fixed release yet; 13.0.0 is the latest),
  time-boxed in the Makefile and CI with the reason in `docs/SECURITY_AND_COMPLIANCE.md`. Removed
  when a patched Pillow ships. Patient images reaching Pillow are already size-capped,
  bomb-guarded and ClamAV-scanned.

### Changed
- #118: react and react-dom 19.3.0 → 19.3.1, motion 14.4.0 → 14.14.0 and sqlalchemy 2.1.5 →
  2.1.10, the newest release within each one's major version. They replace the Dependabot PRs
  #47, #58, #60 and #61, which had fallen behind. Pillow stays at 13.0.0 with the #96 exception:
  no fixed release has shipped.
- #106 (M10-P4): NFR-02 amended (PRD v1.4, the developer, 24 Dec 2026): every patient page under
  300 KB on a first visit and under 2 s on 4G, was 200 KB on 3G. Indian 4G and 5G load 300 KB in
  about half a second. CI checks one limit for every patient page, the landing page included (it
  had its own 210 KB); the specs, ARCHITECTURE, AGENTS and the web guide say 300 KB.
- #94 (M10-P1): landing pricing updated to the pilot prices — Solo ₹2,000, Clinic ₹3,500, Clinic
  Plus ₹5,000 per month (GST included) — with a Monthly/Yearly toggle (yearly is 11 months, one
  month free) that switches with no JavaScript. English and Hindi. Prices appear only on the
  landing, so no other page changed.

### Added
- #133: ops change a clinic's timezone in the ops console's clinic inspector (*Timezone* →
  *Change…*, every IANA zone with Asia/Kolkata first). Refused while the clinic has bookings today
  or later (409 `CLN_CLINIC_HAS_BOOKINGS`, with the count). Otherwise the clinic's future sessions
  follow the new zone's times; reminders already queued and the current month's invoice keep
  theirs. Audited as `clinic.timezone_changed` (from and to), which the owner reads in their audit
  log. `PUT /api/v1/ops/clinics/{id}/timezone` (contract 0.66.0); RUNBOOK §47.
- #131: the owner's **Clinic** tab, first in *Clinic & Team* (`/settings/clinic`; FR-ORG-01,
  FR-ORG-02). Owners edit the clinic's name, phone, address, city, state, pincode and specialties,
  and add, correct, deactivate and reactivate doctors; the server could already do this, but no
  screen reached it. The timezone is shown but is changed by MediEase: `PATCH /api/v1/clinic`
  refuses a different one with 422 `CLN_TIMEZONE_FIXED`. A doctor with bookings today or later is
  not deactivated (409 `CLN_DOCTOR_HAS_BOOKINGS`, with the count), and a changed registration
  number or council needs MediEase's verification again, as before. Contract 0.65.0;
  RUNBOOK §47.
- #122 (M8-P1): a clinic's own WhatsApp number (FR-BIL-WA-01; Q1, Q-P1-1..8). In the ops console's
  clinic inspector, *WhatsApp number* → *Connect…* takes the clinic's Cloud API phone number ID,
  business account ID, access token and app secret, with the confirmation that MediEase's
  templates are approved there. The token is checked with Meta before anything is saved. The
  token and secret are stored encrypted under the new `WHATSAPP_TOKEN_KEYS` and never shown again.
  - The clinic's WhatsApp messages then go out from its number, even while MediEase's own
    messaging is off, and each message records the connection.
  - If Meta refuses the token, the number shows *Error* and the clinic's messages fail with
    `MSG_CONNECTION_ERROR`; they are never sent from MediEase's number instead.
  - Delivery reports signed by the clinic's own app are accepted for its number.
  - Messages from a clinic's own number are billed by Meta to the clinic, so they are not on
    MediEase's invoice.
  - Migration 0049; `GET`/`PUT`/`DELETE /api/v1/ops/clinics/{id}/whatsapp` (contract 0.64.0).
    RUNBOOK §46. **Set `WHATSAPP_TOKEN_KEYS` on the VM before deploying** (DEVELOPER_ACTIONS §M8).
- #122 (M8): credit notes for MediEase's invoices to clinics (FR-BIL-WA-02; Q-CN-1..6). Ops
  cancel an issued or paid invoice in full with *Cancel with credit note…* and a reason. The
  credit note is numbered in its own series (`ME/CN/2026-27/0001`), and the invoice becomes
  *Cancelled* with its number, lines and any payment kept. The owners are told in the app
  (`invoice.credited`) and by email, see the reason on their *Invoices* page and download the
  credit note's PDF (the invoice's own PDF says which credit note cancelled it). A paid invoice's
  money is settled with the clinic outside MediEase. The month can then be drafted again.
  Migration 0048; `POST /api/v1/ops/invoices/{id}/cancel` and two `credit-note.pdf` routes;
  409 `SUB_INVOICE_NOT_CANCELLABLE` (contract 0.63.0). RUNBOOK §45.
- #122 (M8): *Draft a month* on the ops *Billing → Invoices* screen, to invoice a month that has
  ended for one clinic: a clinic, one of the last 12 months, and the draft opens in the inspector.
  The API now refuses the clinic's current month or a later one with 422 `SUB_MONTH_NOT_ENDED`
  (contract 0.62.0); before, it would have charged a month still running. RUNBOOK §45.
- #122 (M8-P6): the invoice screens and the PDF (FR-BIL-WA-02).
  - Owners: an *Invoices* tab after *Plan* in *Clinic & Team* (`/settings/invoices`). Each issued
    or paid invoice shows its month, number, state, lines and total, "Prices include GST", the
    UPI reference once paid, and *Download PDF*. *How to pay* gives MediEase's UPI ID.
  - Ops: *Billing → Invoices* (`/ops/invoices`, `OPS_ADMIN`). It lists a month's invoices with
    their checks; the selected one shows its lines, its PDF (a draft's is a preview) and the
    action its state allows: *Issue…*, *Void…*, *Mark paid…* with the UPI reference, or *Draft
    again*.
  - The PDF says "Invoice" (not "Tax invoice") and names MediEase and the clinic, with the lines,
    the total and "Prices include GST" (no tax line). It is rendered once per state and kept, as
    receipts are. MediEase's details come from the new `INVOICE_SELLER_NAME`, `…_ADDRESS`,
    `…_EMAIL` and `INVOICE_UPI_ID` settings, listed by `make config-check` (contract 0.61.0).
    RUNBOOK §45 is the monthly routine.
- #122 (M8-P5): MediEase's own monthly invoice to each clinic (FR-BIL-WA-02, ADR-0014), back end
  only; the screens and the PDF are P6.
  - Plan prices (₹2,000 / ₹3,500 / ₹5,000 a month, GST included) and a 20% markup on messaging
    usage are stored with the date they take effect (migration 0045).
  - An append-only usage ledger gets one row for each message whose cost settles above zero, in
    the transaction that settles it.
  - An hourly job drafts each active clinic's invoice for the month that just ended in its zone:
    the plan's price (by days in the month the trial ends), WhatsApp and SMS usage at cost after
    the trial, then the markup. Each draft counts any unpriced or unrecorded messages for ops.
  - Ops issue a draft (numbered `ME/2026-27/0001` in the financial year's series), mark it paid
    with the UPI reference, void a draft or draft a month again; each is audited. Issuing tells
    the clinic's owners in the app (`invoice.issued`) and by email. Prices include GST and no tax
    line is shown, because MediEase has no GSTIN yet.
  - API: `/api/v1/ops/invoices…`, `/api/v1/clinic/invoices…` (owners see issued and paid ones
    only); contract 0.60.0. `make seed` gives both sample clinics last month's usage and draft.
- #120: Follow-ups can be filtered by reminder (All reminders, Failed, No consent, None) and, for
  the owner and front desk in a clinic with more than one doctor, by doctor, as the owner's mockup
  draws them. `GET /api/v1/follow-ups/pending` gains `reminder` (`FAILED`, `NO_CONSENT`, `NONE`),
  applied before paging so *Show more* continues the filtered list (contract 0.59.0). A doctor
  keeps *Only my patients*. The sidebar and Today counts are unchanged.
- #114 (M10-P5c): the owner's screens rebuilt to the developer's design
  (`mediease_owner_redesign.html`), in P5a's clinic frame. The owner's sidebar is grouped into
  hubs: Today, *Queue & Requests* (Queue, Booking requests), Patients, Follow-ups, *Billing*
  (Bills, Dues, Collection), *Clinic & Team* (Team, Schedule, Fees, Directory, Plan, Audit log,
  Notifications, Appearance) and the assistant. A hub's pages are tabs at the top of the page,
  each a link that keeps its URL; tab names carry the counts (*Booking requests (N)*, *Dues
  (₹N)*). With the sidebar collapsed, the dues badge becomes a dot. Today:
  *See the queue* first, *Follow-ups and messages* with three figures ("Answered in time" shows
  "–" when there were no requests), and a Team tile beside Pending dues. *Invite someone* opens as
  a centred dialog. The trial notice floats with a 12-second blue line and closes itself (it
  pauses on hover or focus, and a closed notice stays closed for the session). The audit log's
  Details column reads in words: doctors and members by name, other IDs hidden, statuses as
  "Booked → Arrived"; the CSV export is unchanged. The front desk's and the doctor's screens are
  unchanged. No API or seed change.
- #110 (M10-P5b): the doctor's screens rebuilt to the developer's design
  (`mediease_doctor_redesign.html`), in P5a's clinic frame. Today: the *Today | Last 7 days* switch
  beside the title, the quick actions with the doctor's figures (sessions and bookings, patients
  seen, follow-ups overdue), the follow-ups as one row, and a *Last consultation* card (first
  name, code, when, whether it is locked, *Open*). My patients: the search and *Register* beside
  the title, the total under it, *Open* on each row. The consultation: earlier visits as cards, a
  read-only *Messages consent* card with the number to call, the date of birth in the header; read
  only, the notes and vitals as tiles and addenda beside reports. *My bills* without the Doctor
  column for a doctor; the assistant's quick prompt ("Show today's queue"). Today's follow-up count
  is the doctor's own, as their badge and list already were. The API gains `total` on
  `GET /api/v1/my-patients` and `last_consultation` on `GET /api/v1/dashboard/today` (contract
  0.58.0). `make seed` gives the sample doctor a locked consultation with a failed follow-up
  reminder and an addendum (`seed_doctor.py`).
- #108 (M10-P5a): the front desk screens and the clinic frame rebuilt to the developer's design
  (`mediease_front_desk_redesign.html`). The frame, shared by every clinic role: the clinic's name
  and role in the header, the patient search in the middle (`/` focuses it), *Register patient*,
  the light/dark switch and the bell; a profile card at the sidebar's foot with Sign out, the date
  and the clinic's time zone; count badges on Queue, Booking requests, Follow-ups and Dues from the
  new `GET /api/v1/clinic/counts`, refreshed every 30 s. Today: quick actions, the status figures
  as cards, *Next up*, each session with *View queue*, follow-ups and messages, pending dues (the
  dashboard gains the dues figures). Queue: a doctor picker (`/queue?doctor=`) and each session as
  a card. Patients: the patients seen in the last 7 days by doctor, each with the follow-up or the
  amount due (new `GET /api/v1/patients/recent`), and the search for anyone seen earlier. Bills,
  Dues, Collection, Booking requests, Follow-ups and Notifications in the design's cards; the
  assistant fills the window and only the conversation scrolls. *Book* and *Register patient* open
  as a centred sheet, with Book's times two per row from 640 px. Phones keep the menu drawer; table
  cards on phones now turn dark with the page. `make seed` gives `sample-clinic` six weeks of
  visits, bills paid and due, follow-ups due and a queue for today (`seed_desk.py`). Contract
  0.57.0.
- #106 (M10-P4): the patient portal rebuilt to the developer's design (`mediease_patient_redesign.html`).
  From 768 px a sidebar (My care, Discover & help, Settings; the patient and Sign out at its foot)
  replaces the tabs, and the header carries the language switch, *Find a doctor*, a light/dark
  switch and the bell; phones keep the bottom tab bar. Home: the clinic and patient code, three
  quick actions, the next appointment and latest prescription beside the clinic's card.
  Appointments: upcoming and past beside the reminders. Medicines: the Today | Courses switch
  beside the title. *Prescriptions & bills*: the lists beside a reader of the chosen prescription,
  bills with Paid / Due / Cancelled and how they were paid. Account and the assistant in two
  columns. Dark mode on the signed-in portal. The portal bills API gains `payment_modes`
  (contract 0.56.0). `make seed` adds a linked patient, `patient@mediease.example`, with five
  billed visits, a follow-up and an appointment ahead (`seed_portal.py`). Every portal screen is
  under 213 KB at 360 px.
- #104 (M10-P3): one sign-in page for clinic staff and patients, built to the developer's design
  (`mediease_unified_signin_redesign.html`). A *Clinic staff | Patient* switch under the logo; the
  patient tab is `/sign-in?role=patient` (the old `/portal/sign-in` forwards there with `next` and
  `reason`), still with its own form, session and checks (ADR-0015). From 768 px a carousel of four
  drawings, *MediEase* first, with arrows, dots and a pause button; phones show the form only.
  *Forgot password?* opens a dialog for the tab's kind of account. Hindi on the patient tab; the
  staff tab stays English. The landing's header link is now *Sign in*, and its patient links open
  the patient tab. The other sign-in pages (forgot and reset password, invitation, clinic chooser,
  patient sign-up and email verification) use the same card. The patient tab is under 200 KB on a
  phone (NFR-02): 13-17 KB WebP drawings loaded only from 768 px, and the brand font only from
  768 px and never preloaded. Contract 0.55.1 (descriptions only).
- #102 (M10-P2c): the ops console rebuilt to the developer's design (`mediease_ops_redesign.html`),
  every figure from the API. The frame: grouped nav with count badges, a profile foot with when
  the figures were made, a header with the clinic search and *Create clinic*. Clinics: four KPI
  tiles, the clinic cards (sparkline, plan, delivery) filtered by search, status and plan, and the
  selected clinic's inspector (plan, four-week snapshot, onboarding, *Import patients* and
  *Suspend* as dialogs). Clinic usage: the window, five tiles, a weekly chart across clinics and
  each clinic's details. Applications: three queues with counts. Messaging costs: three tiles and
  the per-clinic table. Create clinic: step pills and a live onboarding preview. Light and dark.
  The usage report adds messages not sent over the weeks shown (`not_sent`, contract 0.55.0), and
  `make seed` gives the console weeks of invented history. Clinic screens are unchanged.
- #100 (M10-P2b): the shared shell's sidebar collapses on desktop from a button beside the logo
  into an icon rail (names in a bubble on hover, a click on the rail opens it again; per device,
  no flash); the ops account shows as `MediEase Ops` with no `demo` wording. Mobile keeps the
  off-canvas drawer.
- #98 (M10-P2a): dark mode on the clinic and ops screens. A Sun/Moon switch in the header and an
  Appearance page (light / dark / system, per device); the theme is set before paint, so no flash.
  One palette flipped by CSS variables, so screens turn dark without markup changes. Landing,
  sign-in, apply and patient pages stay light until their phases; printing stays light.
- #92: the nightly demo job (RUNBOOK §37b): `scripts/demo-daily.sh` on a 00:05 IST timer keeps the
  demo clinics listed on the VM current (4-8 visits a day, today's bookings, the week ahead) and
  creates one more invented clinic after 30 days. It refuses any clinic that is not a bundled demo.
- #90: printed prescriptions carry the official MediEase emblem in the footer (layout 4), in place
  of the placeholder mark. Prescriptions issued before keep their layout and reprint as issued.
- #88: `make demo-refresh` (RUNBOOK §37a) brings the demo clinic's days up to date: the demo's
  past visits on the days since its last completed visit, a queue for today and the week's
  appointments ahead. A second run the same day adds nothing; it refuses any other clinic.
- M9 (#86): ops **Import patients** (`/ops/clinics/<id>/import`, FR-OPS-02, FR-PAT-08), opened from
  each clinic's row: choose a CSV, *Check file* (a dry run; nothing is saved), read what each row
  would do (rows with a problem by column, a phone already in use, already registered), then
  *Import N patients*, which names the new codes. A blank template downloads from the page. The
  checklist's "Patients imported" step shows in the clinic list.
- M9-P3 (#86): failed sign-in spikes and webhook signature failures are alerted by the watch.
- M9-P5 (#86): the onboarding rehearsal (RUNBOOK §44) and `make onboarding-report SLUG=<slug>`,
  which reads a clinic's onboarding checklist and prints the minutes to each step and whether the
  60-minute goal (G4) was met.
- M9-P3 (#86): patient data requests (spec patient-data-requests, RUNBOOK §43).
  `make patient-data ARGS="export <clinic-slug> <code>"` writes one patient's whole record and
  files as an AES-256 zip whose password is shown once; `ARGS="erase …"` anonymises the patient
  and keeps the clinical record the clinic must retain. Both run only on the clinic owner's
  written request and are audited. New dependency `pyzipper`. `docs/DEVELOPER_ACTIONS.md` lists
  what the developer does by hand for each phase.
- M9-P3 (#86): the security review (SECURITY_AND_COMPLIANCE §3, M9 design §12).
  `scripts/log-review.sh` counts phone-, email- and Aadhaar-like values in each service's log
  without printing them (RUNBOOK §42); the breach procedure gains its clocks (RUNBOOK §15); the
  sub-processor list (SECURITY_AND_COMPLIANCE §5).
- M9-P2 (#86): alerting (NFR-03, NFR-04; RUNBOOK §41). A Google Cloud Monitoring uptime check on
  `/ready`, and `scripts/watch.sh` on a 5-minute systemd timer on the VM
  (`infra/gcp/mediease-watch.*`) that emails `OPS_ALERT_EMAIL` when a container is down or
  unhealthy, the API has 5 server errors in 5 minutes, jobs die, stick or wait over 10 minutes,
  the backup fails or is older than 26 hours, the disk passes 85% or the certificate has under 14
  days. Only on a change and once a day while it lasts; site-down at any hour, the rest
  08:00–22:00 IST. New setting `OPS_ALERT_EMAIL`, `make watch` (shows, sends nothing) and
  `make alert-test`; `make config-check` shows the alert address masked.
- M9-P4 (#77): ops *Clinic usage* (`/ops/usage`, FR-OPS-03; spec ops-clinic-usage). For each
  clinic: last active, its people and who was active in 7 days, patients, appointments, visits,
  prescriptions and bills per week (4, 8 or 12 weeks, Monday–Sunday India time) and in total,
  and failed messages and dead jobs in 7 days. Counts only. *Download CSV* gives the usage
  evidence for all clinics or one. `GET /api/v1/ops/clinic-usage`, contract 0.54.0.
- M9 (#75): `make import-clinic` loads one clinic with its people and recent history (visits,
  prescriptions, bills, payments, follow-ups, upcoming appointments, patient app logins) from CSV
  files, through the domain's rules, in one transaction (spec clinic-import). A complete invented
  demo clinic is bundled (`DEMO=1`); passwords are generated and printed once; production asks
  for the slug.
- M9 (#75): production on one Google Cloud VM (ADR-0026): `infra/gcp/` (compose override with
  Caddy for HTTPS, the production settings by name, `new-env.sh`, the backup timer),
  `scripts/backup.sh` and `scripts/restore-check.sh` (nightly dump and files to a private bucket,
  the restore drill), and `make smoke-live` for the deployed site (RUNBOOK §37–§39).
- M9 (#75): `MESSAGING_PROVIDER=disabled` for a deployment while WhatsApp may not send
  (reminders-and-messaging R23). Nothing is sent; each message shows "Not sent: WhatsApp messages
  are switched off for now" (`MSG_CHANNEL_DISABLED`), with no retry, no alert to the desk and no
  SMS fallback. Allowed in production; the console provider stays refused there.
- M7e (#73): the installable app and pop-up alerts (web push) for patients and staff (spec
  web-push; ADR-0025). MediEase installs from the browser and shows an offline page; staff and
  patients turn alerts on per device (Settings → Notifications, portal Account) and per kind.
  Every notice also goes by push with fixed words per kind, never a name, time or medicine, held
  until 08:00 at night; expired devices are disabled. Appointment and follow-up reminders now
  reach app users without WhatsApp (status `SENT_IN_APP`). Migrations `0043`, `0044`; contracts
  0.52.0, 0.53.0; settings `VAPID_*`, `PUSH_PROVIDER`, `PUBLIC_READS_PER_MINUTE`,
  `TRUSTED_PROXY_SECRET`; `make vapid-keys`; dependency `pywebpush`. Android and iPhone checks:
  see the design §8.
- M7b (#65): verified prescription uploads (FR-UPL-01..05, NFR-20; spec prescription-uploads;
  ADR-0023). On `/portal/assistant` a patient account uploads a photo or PDF of a MediEase
  prescription, or types its verification code. The file is held in quarantine, scanned by
  ClamAV on a separate upload worker, reduced to its MediEase ID (QR or the PDF text layer; no
  OCR) and deleted. The ID is verified against the account's own linked records, or for
  anyone else's prescription by the patient's last 4 phone digits (24 hours, nothing linked).
  An older version is never swapped silently: the user chooses it or the latest. The assistant
  explains only the database record. Uploads are never shown to staff. Migration `0042`,
  contract 0.51.0, compose services `clamav` and `upload-worker`, settings `WORKER_QUEUE` and
  `CLAMD_*`.
- M7a (#65): the assistant (FR-AI-01..04; spec assistant; ADR-0013, ADR-0024). A patient
  assistant at `/portal/assistant` (booking requests by chat, appointments, the chosen
  prescription restated from its record) and a staff assistant at `/assistant` (queue, sessions,
  patients, book, cancel, move), both acting with the caller's own permissions; writes need an
  explicit Confirm of a signed, single-use proposal; advice questions get a fixed referral before
  the model. The model sits behind `LlmPort`: the console rules by default, Groq, DeepInfra or
  OpenAI by settings (`LLM_*`). Contract 0.50.0.
- M7a-P1 (#65): prescriptions issued from now on print layout 3 with the MediEase mark, a
  verification code and a QR code holding only `MEDIEASE-RX:1:<id>` on every page (FR-RX-11).

### Fixed
- #30: an oversized upload or ops patient import through the web origin now answers the API's
  413 envelope from a size-checked route handler instead of an occasional 500 from the proxy.

### Security
- M9-P3 (#86): staff password sign-in is limited to 30 attempts a minute per caller, like the
  portal's; PostgreSQL logs constraint errors without the row's values (`log_error_verbosity=terse`);
  Next.js 16.4.6 and the dev tree updated, so `make audit` reports nothing.
- Next.js 16.4.0 → 16.4.3 (#49): the October 2026 out-of-band release fixing GHSA-2464-fhr4-w9xw
  (critical: remote code execution in the Image Optimization API with SVG files), GHSA-673q-mjm6-r5xr
  (critical: remote code execution in `use cache` functions) and GHSA-p3m5-59mp-jv5r (denial of
  service with Server Actions). Found by CI's blocking production `npm audit`. `eslint-config-next`
  stays at 16.3.8 (dev only).

### Changed
- #82 (FR-ONB-01): applying to join MediEase follows the developer's "Progressive Role Matrix"
  design. A full-width top bar has the logo where the landing page has it and a five-step tracker;
  "Who is applying" is two cards side by side (a clinic, a doctor with my own practice), each
  listing what it includes; a bottom bar holds the reply promise, Back and Next; steps 2-5 are a
  white card each. Back on step 1 returns to the landing page, and the browser's Back and Forward
  move one step at a time. The way home keeps the landing page's language (`?lang=`), so the
  patient app's Hindi cookie no longer switches it; the Hindi landing page's Apply links pass
  `?lang=hi`. Fields, checks and sending are unchanged.
- #82 (FR-AUTH-01, FR-AUTH-07): staff sign-in is one rounded card on a soft sage page, from the
  developer's design. From 768 px the left half is a mint panel with a doctor-and-patient line
  drawing (`public/brand/sign-in-care.svg`) and four highlights with dots; the right half has
  the MediEase logo over the form. The form has lighter 44 px fields with an eye toggle inside
  the password field, Forgot password under it, a dark Sign in button, a compact Sign in with
  Google button and "Are you new? Apply to join MediEase". Forgot and reset password,
  invitations and the clinic chooser share the frame and the dark button; patient pages are
  unchanged.
- #82 (FR-LND-01): the page behind cards is a warm off-white (`#FAFAF7`) and the primary teal is
  `#0F766E` (white text 5.5:1); the queue's status dots are amber, sky and green. Landing
  sections alternate with a light teal (`#F0FDFA`); the hero drawing drops the booked slot, is
  capped at 384 px on tablets, and the eyebrow pill is a teal fill; second actions share Find a
  doctor's outline; the header gains a hairline and soft shadow once the page scrolls.
- #82 (FR-LND-01): the landing page sections run up to 1440 px with a 48 px margin. The hero has
  the text and buttons on the left and, from tablet width up, a wordless drawing of the clinic's
  day (`public/brand/landing-clinic-day.svg`: the queue and a prescription with its QR code) on
  the right; "Your clinic, organised. Your patients, informed." is a large extra-bold
  headline (square full stops in English), and Find a doctor is an outlined button that grows and
  changes colour while pressed. The landing page's first-load check allows 210 KB (other pages
  keep 200 KB).
- #80 (FR-LND-01): the landing page header is a solid, full-width bar with its contents edge to
  edge: the logo and section links on the left; a rounded language pill, Staff sign in and Apply
  on the right. Below desktop width the extra items move into the full-screen menu, which now
  unlocks page scrolling when it is hidden at desktop width and closes on Escape.
- M6d-P1 (#63, D8): the public doctor fee is now the consultation price from the fee schedule,
  shown only when the owner turns on *Show the consultation fee publicly* (*Directory*). The
  profile `PUT` takes `show_fee` and refuses `fee_paise`; the `Doctor` body has `show_fee`
  instead of `fee_paise`. Migration `0036` carries each M6c fee over, so public pages show the
  same fee; `doctors.fee_paise` is deprecated (kept, unused).
- CI (#19): web `npm audit` now blocks on production dependencies only (`--omit=dev`); the
  full-tree audit still runs but is non-blocking. Reason: braces advisory GHSA-vfj7-8cjw-p6xm
  (CVE-2026-93687, braces ≤ 3.0.3) has no patched version and is reachable only through
  `eslint-config-next` → `@next/eslint-plugin-next` → `fast-glob` → `micromatch` (dev-only, not in
  the web image). Revisit when braces is patched or Next drops `fast-glob`. `make audit` mirrors CI.

### Added
- M6d-P7 (#63): plans, the trial and limits (FR-SUB-01; spec plans-and-trial). Each clinic is on Solo
  (1 doctor, 2 people), Clinic (3, 5) or Clinic Plus (5, no limit on people), chosen by ops (Clinic by
  default; an approved application by its doctors) and enforced on every path that adds or brings
  back a doctor or a member (`SUB_LIMIT_REACHED`). A 14-day trial starts when the owner joins; when it
  ends the owner sees a notice and ops a flag, and nothing locks. *Settings → Plan* for owners, a *Plan*
  column with a picker in the ops clinic list (`SUB_PLAN_TOO_SMALL` below the clinic's use). Doctors
  can now be brought back (`is_active: true`). Migration `0041` puts every existing clinic on Clinic
  Plus with no trial; contract 0.49.0.
- M6d-P6 (#63): report attachments on visits (FR-VIS-04; spec visit-attachments). A PDF, JPEG or
  PNG of at most 10 MB, recognised by its first bytes, attached from the consultation screen or, by
  the front desk, from the queue row (*Attach report…*, D7: the desk cannot open it). Opening needs
  `CLINICAL_VIEW` and is audited; the uploader may delete within 24 hours; the visit's doctor shares
  a report with the patient's portal (*Reports from your doctor*). New permission `ATTACHMENTS_ADD`,
  migration `0040`, contract 0.48.0, five `VIS_` errors. The file sniffer moved to
  `domain/shared/files.py` (certificates unchanged).
- M6d-P5 (#63): the daily collection (FR-BIL-06; spec billing R55-R62). *Collection* for owners
  and the front desk shows one clinic-local day's payments and refunds by mode and by doctor, the
  net and the entries (voids listed, not counted), with an audited, formula-safe CSV export. The
  reconciliation test (the milestone's exit criterion) checks the net against the recorded payments.
  Contract 0.47.0.
- M6d-P4 (#63): receipts (FR-BIL-04; spec billing R43-R54). *Print bill* gives the bill, credit
  notes, payments and balance as a PDF on the letterhead, rendered once per state. The receipt link
  `/r/<token>` (QR at the desk) works with the last 4 digits of the patient's phone and the
  prescription link's lockout. The patient portal gains *Bills* with each receipt. Migration
  `0039` (receipt links), contract 0.46.0. WhatsApp sending waits for an approved template (D6).
- M6d-P3 (#63): payments, refunds and dues (FR-BIL-03, 05; spec billing R31-R42). Cash, UPI or
  card payments on issued bills, partial allowed, never more than the balance. A refund after
  a credit note leaves a bill overpaid. A void the same day with a reason. *Dues* for owners
  and the front desk (new `COLLECTION_VIEW`), and the amount owed on queue rows and the patient
  profile. Migration `0038`, contract 0.45.0, four `BIL_` errors.
- M6d-P2 (#63): bills and credit notes (FR-BIL-02, 07; spec billing R13-R30; ADR-0022). Drafts
  for a patient or from a completed visit (the doctor's consultation filled in), lines from the
  fee schedule or typed, line and bill discounts in rupees or percent, notes. *Issue* numbers a
  bill per financial year (`<prefix>/26-27/0001`) and freezes it. Credit notes
  (`<prefix>/CN/26-27/0001`) reverse chosen lines once and cancel a fully credited bill. Doctors
  see only their own bills. Screens: *Bills*, the bill page, the patient's bills, *Bill this visit*
  in the queue. Migration `0037`, contract 0.44.0, seven `BIL_` errors.
- M6d-P1 (#63): the clinic's fee schedule (FR-BIL-01; spec billing R1-R12). Services
  (consultation, follow-up, procedure, other) with an optional default price and each doctor's
  own price, in paise (migration `0036`); every clinic starts with *Consultation* and
  *Follow-up*. The owner's *Settings → Fees* page (amounts typed in rupees); doctors and the
  front desk read it. New permissions `BILLING_MANAGE` and `FEES_MANAGE`, audit category
  *Billing*, errors `BIL_SERVICE_NAME_TAKEN` and `BIL_TOO_MANY_SERVICES`; contract 0.43.0.
- M6c-P8 (#53): the landing page at `/` for signed-out visitors (FR-LND-01..03): the clinic path
  (problem, features, a screen per role, the 5-minute set-up promise, pilot pricing from PRD §12,
  privacy and safety, FAQ, *Apply to join MediEase*) and the patient path (*Find a doctor*, the
  patient app's sign-in). English and Hindi, indexable, no images, PII-free analytics events
  queued in the page (no processor yet). Signed-in staff still land on Today.
- M6c-P7 (#53): from search to a request (FR-DIS-08; spec discovery R11-R15). Search results open
  the profile with `via=directory`; a clinic that has left the directory since then answers like
  an unknown page, while its own link keeps working. The chosen time, sign-in and the request keep
  the same rule. The portal's *Find a doctor* now opens `/find`. Contract 0.42.0.
- M6c-P6 (#53): directory search (FR-DIS-01, 02, 04, 05; spec discovery R1-R10; ADR-0021). `/find`
  searches doctors and clinics by name or specialty, city or PIN, specialty, language and "free in
  the next 7 days", ordered by relevance, then place (same PIN, same city, same PIN district), then
  the first free day. Only discoverable clinics and public doctors are ever returned. English and
  Hindi; works without JavaScript. Migration `0035` (`pg_trgm`); contract 0.41.0.
- M6c-P5 (#53): public profiles (FR-DIS-03, 06, 07; spec clinic-onboarding R59-R64). A clinic's
  page shows its specialties and each doctor's languages and fee; each doctor has a profile at
  `/c/{slug}/doctors/{id}`. Only doctors who are active, verified and shown appear. Pages are
  indexable only when the clinic is discoverable and has not opted out; `sitemap.xml` and
  `robots.txt` are served. Owners set languages, fees and the search-engine switch on
  *Directory*. Contract 0.40.0.
- M6c-P4 (#53): owners choose whether their clinic is in the MediEase directory and which doctors
  are shown (FR-ONB-09, 10; spec clinic-onboarding R50-R55). The *Directory* page says what is in
  the way (verification, the address, a verified and visible doctor with weekly hours). Ops can
  suspend and reactivate a clinic (FR-ONB-05, R56-R58): suspension stops its page and booking at
  once and withdraws its open requests, telling each patient in the app. Contract 0.39.0; errors
  `CLN_LISTING_BLOCKED`, `CLN_DOCTOR_NOT_VERIFIED`; decline reason `CLINIC_UNAVAILABLE`.
- M6c-P2, P3 (#53): MediEase reviews applications and approved clinics are created through the one
  creation path (FR-ONB-03..06, 08; spec clinic-onboarding R24-R49). Ops roles `OPS_ADMIN` and
  `OPS_REVIEWER` (every existing ops user holds both). Reviewers work a queue at
  `/ops/applications`: take an application, open each certificate (audited, never a public link),
  record a check per doctor, then reject with a reason the applicant is emailed, or approve. Approving
  creates the clinic, its verified doctors and the owner's emailed invitation in one transaction;
  the clinic goes live when the owner accepts. A clinic's public page now needs it to be `ACTIVE`
  **and verified**; ops-created clinics are verified doctor by doctor. Rejected applications are
  deleted 180 days after the decision. Migrations `0033`, `0034`; contract 0.37.0, 0.38.0; errors
  `ONB_ALREADY_TAKEN`, `ONB_NOT_UNDER_REVIEW`.
- M6c-P1 (#53): clinics and doctors with their own practice can apply to join MediEase at
  `/apply` (FR-ONB-01, 02, 07; spec clinic-onboarding R1-R23; ADR-0020). Five short steps at 360 px
  (158 KB): the clinic, the owner, and each doctor's registration details with the certificate
  (PDF, JPEG or PNG, up to 5 MB, checked by its content). The owner confirms the email from a link;
  only then does the application reach MediEase, and ops see it waiting on `/ops`. The form and
  the "received" email say MediEase will reply within 2 working days. Nothing creates a clinic or
  an account before approval. Limits per address, phone and email; duplicate registration numbers
  are flagged for the reviewer; unconfirmed applications are deleted after 72 hours. English only
  in M6c. Migration `0032`, contract 0.36.0.
- M6b-P6 (#51): patient notifications and the live token link (FR-NTF-04, 05 for patients,
  FR-REM-03, FR-QUE-06; spec patient-portal R55-R74; ADR-0019). The portal header has a bell with
  the unread count and a *Notifications* screen: booking answers (accepted, declined with the
  reason's words, another time suggested, expired), appointments booked, moved or cancelled by
  staff, a new prescription, and medicine times from the reminder choices ("Morning medicines ·
  08:00", never a medicine name), in English or Hindi. Each notice is written once per account and
  event (a database constraint). The four booking answers are also emailed to a verified address,
  without the reason. *Account -> Notifications* turns each kind off in the app or by email. Today's
  appointments have *Live queue*, and staff can *Copy live link* from the queue row: a public page
  with no sign-in showing the token or time, how many are ahead and who is being seen, refreshed
  every 20 seconds, valid that day only. Migration `0031`, contract 0.35.0.
- M6b-P5 (#51): answering booking requests (FR-BKG-04..07, FR-PRT-06 a; spec R31-R52). The
  *Booking requests* inbox has Open and Answered lists with Accept (book the time for a chosen or
  new record and link the patient's app), Propose another time (the hold moves; the patient
  accepts or says no thanks in *My appointments*) and Decline (a reason the patient reads in
  English or Hindi; a staff-only note). Exactly one answer wins, under the request's row lock
  (`BKG_ALREADY_ANSWERED`). An unanswered request expires at its deadline, persisted by a 5-minute
  sweep. The nav and Today show the open count; owners see the answered-in-time rate; candidates
  show a 12-month no-show count. Migration `0030`, contract 0.34.0.
- M6b-P4 (#51): the public clinic page `/c/{slug}` and booking requests with a soft hold
  (FR-PUB-01..04, FR-BKG-01..03, 07, NFR-17, NFR-19; ADR-0018). A clinic's page (English and
  Hindi, 360 px, under 200 KB) shows only what it publishes and the next 14 days of free times; an
  unknown or inactive clinic is one plain 404. A patient with a verified account asks for a time:
  the request holds it for the clinic's setting (default 2 hours, 30 minutes to 8 hours), stays
  open up to 4 hours, and shows as *Requested* in *My appointments*; after the hold the time can
  be booked again. Owners and front desk are notified (no reason, phone or age in it) and see a
  *Booking requests* list and *Held* times in the booking drawer; booking over a hold needs
  *Book anyway* and is audited. Limits per account, address and phone. Age and sex are optional
  unless the clinic asks. Contract 0.33.0, migration `0029`, error codes `APT_SLOT_HELD`,
  `PRT_REQUEST_EXISTS`, `PRT_TOO_MANY_REQUESTS`, `PRT_RATE_LIMITED`; RUNBOOK 24.
- M6b-P3b (#51): dose tracking (FR-REM-03; portal R45–R54; decisions D4, D5). On *Today* the
  patient marks each timed dose Taken or Skipped, with the time marked, and may change or clear it
  from 00:00 of its day until 48 hours after its time; a past dose with no mark shows "Not recorded"
  and is never stored; for Skipped and Not recorded the only guidance is to contact the clinic.
  *Courses* show each version's history with counts per state. Private to the patient: no staff
  or ops route, no audit row per mark, IDs and counts only in logs. Kept one year after the course
  (subject to privacy and legal review); `make dose-data` exports or deletes an account's records
  on request. Migration `0028`, contract 0.32.0.
- M6b-P3 (#51): the medicine planner (FR-REM-03; prescriptions R21–R25; portal R28–R44;
  decisions D1–D3, D6, D8, D9). Frequency is now any 0/1 pattern of 3 or 4 slots (or SOS, ONCE,
  CUSTOM), read by one domain engine (`schedule.py`, `plan.py`) that the editor (via
  `GET /rx-vocabulary`), the PDF (layout 2's Medicine schedule), the patient page and the portal use;
  non-blocking bedtime notes for the doctor; explicit duration kinds and an optional start day;
  with-water, warm-water and milk instructions. The portal gains a *Medicines* tab (*Today* by time
  of day, *Courses*), the person's times of day under *Account*, and reminder choices per line and
  slot (stored; delivery in M6b-P6). Migration `0027`, contract 0.31.0. `1-1-1` now reads "Three
  times a day, morning, afternoon and night".
- M6b-P2 (#51): the patient portal's screens (FR-PRT-03, 04, 05, 07; NFR-02, 10, 11; decisions
  1A–8A). A signed-in shell with bottom tabs at 360 px (*Home*, *Appointments*, *Prescriptions*,
  *Account*); a fresh dashboard with *Find a doctor* (an interim page until directory search,
  M6c); My Appointments grouped by clinic, on each clinic's clock, with statuses in words; the
  prescription page and its PDF inside the portal; linked clinics and unlinking under *Account*.
  English and Hindi (`src/lib/i18n/portal.ts`): the language is kept on the account (migration
  `0026`, `PATCH /portal/me`), and a `me_pt_lang` cookie sets the signed-out pages' language and a
  new account's. Contract 0.30.0 (the clinic's `timezone` on links and appointment groups). Each
  portal screen measured at 169–175 KB on first load; Playwright runs axe (`@axe-core/playwright`
  4.14.0, dev-only) on every portal screen in both languages.
- M6b-P1 (#51): linking a patient account to a clinic's record, and the read-only patient API
  (FR-PRT-02, FR-PRT-03, FR-PRT-06 b and c, NFR-18; decisions 1A–8A). Staff invite a patient from
  the profile's new *Patient app* card (a single-use link and QR code, shown once, 7 days); the
  patient opens it signed in (or signs up on the way) and confirms. A verified account can also
  choose *Save to my MediEase* on a prescription page and pass the same last-4 check, with the
  same lockout. Either side can unlink. The portal API lists the linked clinics, appointments by
  clinic, current prescriptions (the patient page and PDF) and reminders, all through one scope
  of the account's active links, so another clinic's or another record's ID is 404; a new tenancy
  suite enforces it for every `@patient` route with an ID. Migration `0025`
  (`patient_account_links`, `patient_portal_invites`), contract 0.29.0, errors
  `PRT_INVITE_INVALID`, `PRT_ALREADY_LINKED`, `PRT_UNVERIFIED_ACCOUNT`, audit actions
  `patient.portal_invited`, `patient.portal_linked`, `patient.portal_unlinked`.- M6a-P8 (#49): appointment reminders, bookings to move after leave, and the owner's audit log
  (FR-APT-08, FR-APT-09, FR-AUD-03; decisions 1A–8A). A booking now gets WhatsApp reminders at
  19:00 the evening before and a set number of hours before the visit (per clinic, default 2;
  never 21:00–08:00), scheduled, moved and cancelled with the booking by the notification service
  and re-checked when due (`REM_APPOINTMENT_CHANGED`, `REM_TOO_LATE`); staff cannot move one
  alone (`REM_FOLLOWS_APPOINTMENT`). Leave or a schedule change that keeps booked sessions lists
  them on *Bookings to move* (`GET /appointments/to-move`, a Today tile, a queue banner and an
  in-app notice to the owners and front desk); cancelling one as *Doctor unavailable* or *Clinic
  request* tells a consenting patient (`send_cancellation_notice`). Owners get *Audit log*
  (`GET /audit-events`, a new `AUDIT_VIEW` permission): the clinic's events in words, filtered
  and paged, with a bounded CSV export that is itself audited (`audit.exported`;
  `AUD_RANGE_TOO_LONG`). Two templates (`appointment_reminder`, `appointment_cancelled`) await
  L-02. Migration `0024`, contract 0.28.0. No new dependency.- M6a-P7 (#49): the notification service and notification centre (FR-NTF-02..06; ADR-0017
  Accepted; decisions 1A–8A). Features publish domain events in their own transaction
  (`publish(uow, event)`); `NotificationService` writes in-app notifications and is now the only
  path from a feature to WhatsApp. It enqueues the M5 booking confirmation and prescription link
  with their unchanged keys and consent checks. A booking, reschedule, cancellation, arrival or
  walk-in tells the appointment's doctor. A failed message (sender or webhook) tells the owners
  and front desk. An accepted invitation tells the owners. The member who made the change is
  never told. Titles come from a typed catalogue ("Asha · SC-0004 booked for 23 Oct, token 4"),
  never clinical. New tables `notifications` and `notification_preferences` (migration `0023`;
  90-day purge). Six routes under `/api/v1/notifications` (list, summary with ETag, read,
  read-all, preferences), contract 0.27.0. Audit action `notification.preferences_changed`. The
  web header gets a bell with the unread count (polled every 15 s, a drawer of the latest 30,
  *Mark all as read*, a polite live region), each workspace's menu gets *Notifications*
  (`/settings/notifications`, one switch per kind), and `/queue?date=` opens a day. Reminders,
  the SMS fallback and the STOP confirmation are unchanged. No new dependency.
- M6a-P6 (#49): role workspaces (FR-UX-01..06, FR-ORG-03, FR-ONB-08; decisions 1A–8A). Owner,
  Doctor and Front desk each get their own navigation, Today and three quick actions; a
  workspace is a web view and never changes permissions. A practising owner (an owner with a
  linked doctor profile, `doctor_id` now on `/me`) gets an Owner | Doctor switch, remembered per
  clinic; the Doctor view shows only their own sessions (`GET /dashboard/today?view=doctor`),
  *My patients* (new `GET /my-patients`: patients this doctor has seen, latest visit first, who
  and when only; index in migration `0022`), *My follow-ups* (`doctor_id` on pending
  follow-ups) and a read-only *My schedule*. The ops wizard links an invited owner to Doctor 1
  (`doctor_id` on the invitation), and Team gets *Link doctor profile*. New error
  `CLN_NO_DOCTOR_PROFILE`; contract 0.26.0; a seeded `sample-family-clinic` with a practising
  owner. No new dependency.
- M6a-P5 (#49): the owner's Team page (FR-ORG-07, decisions 1A–8A). `/team` (sidebar *Team*,
  owners only) lists every member with role, status, email or phone, invitation expiry and a
  *Doctor profile* badge, as a table from 768 px and cards below. Owners invite (an email address
  gets an email from the worker, new clinic job `send_staff_invite`, with the secret made at send
  time and never shown; phone-only shows the link once), resend (the old link stops working at
  once), change a role (warned before demoting themselves), deactivate (not their own row) and
  invite a deactivated member back (`DEACTIVATED → INVITED`, `staff.reinvited`). Limits: 10
  invitations an hour per clinic, 3 resends per member (`CLN_INVITE_RATE_LIMITED`). Contract
  0.25.0 (fuller `StaffMember`, `TeamInvitation`, `POST /clinic/staff/{id}/resend`). No
  migration and no new dependency. Ops invitations still show the link (until M6c). (FR-AUTH-08, FR-AUTH-05; ADR-0016
  Accepted, decisions 1A–8A). An `EmailPort` with one standard-library SMTP adapter (Brevo free
  for the pilot, L-11; Resend or SES Mumbai by settings), and a pinned Mailpit container
  (`axllent/mailpit:v1.32.0`) catching mail locally at localhost:8025. Requests enqueue the new
  system job `send_auth_email`; the worker makes the single-use token (stored as a digest in
  `email_tokens`, migration `0021`) and sends, so no secret is ever stored. Patients verify a
  password account's email from a page that POSTs (banner and resend, 3 an hour, on `/portal`);
  staff and patients reset a forgotten password (`/forgot-password`, `/portal/forgot-password`)
  with the same 202 for any address, a 30-minute link, the lockout cleared, every session ended
  and a "password changed" email; Google-only patients get a "use Google" notice. Contract
  0.24.0. No new Python or npm dependency. Also: the FR-REM-07 journey no longer tries to cancel
  an earlier booking whose session has ended (it failed on reruns after clinic hours).
- M6a-P3 (#49): patient accounts and Google sign-in (FR-AUTH-07, FR-PRT-01; ADR-0015 Accepted,
  decisions 1A–8A). Patients sign up with a name, email and password (the staff policy) or with
  Google, in `patient_accounts` apart from staff users, with their own sessions: cookies
  `me_pt_access`/`me_pt_refresh`/`me_pt_csrf`, JWT audience `mediease-portal`, routes under
  `/api/v1/portal/` behind a new `@patient` policy; each kind of token is 401 on the other's
  routes (a permanent suite enumerates every route). Google is an OpenID Connect code flow with
  PKCE run by the API (`/api/v1/auth/google/start`, `/callback`; the ID token checked against
  Google's keys, `iss`, `aud`, `exp`, `nonce`): staff are linked once by verified email and then
  by `sub`, never created, and ops users may not use it; patients get a verified account. A
  local-only fake provider (`GOOGLE_OIDC_PROVIDER=fake`, refused when deployed) runs the same
  flow without L-09. Sign-up, sign-in and Google are rate limited per caller
  (`AUTH_RATE_LIMITED`). Migration `0020` (three tables, actor type `PATIENT`); contract 0.23.0.
  Web: *Continue with Google* on `/sign-in`, and `/portal/sign-in`, `/portal/sign-up` and the
  `/portal` account page at 360 px, with the proxy sending portal visitors to the portal's own
  sign-in. No new dependency.
- M6-P2 (#49): every clinic, ops and sign-in screen on the design system (decisions 1A–8A). Lists
  (queue, patient search, follow-ups, ops clinics, a patient's appointments and messages) are
  tables from 768 px and cards below, from one markup with explicit ARIA roles; drawers and
  dialogs slide or fade in with CSS only (none with reduced motion); the queue, follow-ups and
  reminders glide when they reorder, with Motion's layout features loaded on first use; form
  fields share components/ui/Field; the clinic and ops consoles share one responsive Shell;
  sign-in, invitations and the clinic chooser sit in a centred card. The patient page takes the
  colours only (153 KB first visit). No API change.
- M6-P1 (#49): the design system and *Today* (decisions 1A–6A, decision 2 amended by the
  developer). Tokens in Tailwind's `@theme` (teal brand, slate, one accent per status, system
  fonts); our own primitives in `apps/web/src/components/ui/` (Button, Card, StatTile,
  StatusBadge, PageHeader, EmptyState, Skeleton, Tabs), with Tabs on `@radix-ui/react-tabs` 1.2.1
  for its keyboard and ARIA behaviour; `motion` 14.4.0 through `LazyMotion` with reduced motion
  honoured, in the clinic and ops shells only (never `/p/…`). The clinic shell is responsive: a
  sidebar from 1024 px, a Menu drawer below. New `GET /api/v1/dashboard/today` (contract 0.22.0):
  counts shaped by role, a 7-day strip with `USAGE_METRICS_VIEW`, ETag and 304. Clinic members
  now land on `/today`; the queue keeps `/queue`. Web tests run on half the cores (a load-timing
  fix, DEBUG_JOURNAL 20 Oct 2026).
- M5 closed (#40): P1–P6 complete. Pending, with credentials to follow: the live WhatsApp test
  through Meta's test number (L-01, L-02) and the real SMS provider (L-03).
- M5-P6 (#40): the reminder and message screens (FR-REM-02, 05, 07; FR-MSG-04; spec R16-R18).
  The consultation shows the issued prescription's reminder as a chip beside its follow-up date;
  the patient profile lists reminders (move, cancel, add a manual one) and the message history,
  status only, from the new `GET /api/v1/patients/{id}/messages` (contract 0.21.0); failed
  messages say why in plain words with *Call patient*. `/follow-ups` lists overdue follow-ups with
  *Book follow-up* in two interactions. The ops console gains `/ops/messaging-costs`. `make seed`
  adds one overdue follow-up; a new Playwright journey file covers the three screens.
- M5-P5 (#40): opting out by reply, the SMS fallback and message costs (FR-MSG-05, FR-REM-06; spec
  R14, R18, R19; AC5). A WhatsApp reply of STOP, UNSUBSCRIBE, रोकें or बंद opts the sender out in
  every clinic that has messaged that number (a family sharing the phone together), with a SYSTEM
  `patient.opted_out` audit event, and each such clinic replies `opt_out_confirmed`; only a STOP
  keeps its sender's number, encrypted, until processed (migration `0018`: `ix_patients_phone_e164`,
  source type `OPT_OUT`). Behind `MESSAGING_SMS_FALLBACK_ENABLED` (off), a follow-up reminder
  WhatsApp definitely could not deliver gets one SMS if the patient consented to SMS; only a
  console SMS provider exists until L-03, refused in production. Each message records its cost in
  millipaise from `prices.yaml` (migration `0019`), and ops read every clinic's month with
  `GET /api/v1/ops/messaging-costs?month=YYYY-MM`. Contract 0.20.0, web types regenerated. New
  error code `WH_STOP_UNMATCHED`.
- M5-P4 (#40): follow-up reminders and the automatic no-show (FR-REM-01, 02, 04, 05, 07; spec
  R1–R5, R17; appointments R10; AC1, AC2). Issuing a prescription with a follow-up date schedules
  a reminder for 09:00 clinic time the day before (`reminders`, migration `0017`); revisions move
  or cancel the chain's one reminder, and every move gives the reminder a new revision so an
  older send job does nothing. Nothing is sent 21:00–08:00 clinic time (deferred to 08:00);
  consent is read again at send time (`SKIPPED_NO_CONSENT`); the reminder then shows its message's
  status. Staff schedule, move and cancel reminders (`/api/v1/patients/{id}/reminders`,
  `/api/v1/reminders/{id}`), and `/api/v1/follow-ups/pending` lists patients whose follow-up date
  passed without a completed visit. Every 5 minutes, bookings still `BOOKED` an hour after their
  session become `NO_SHOW` (history with no user, SYSTEM audit), one job per clinic. Contract
  0.19.0, web types regenerated. New error codes `REM_CLINIC_PHONE_MISSING`, `REM_NOT_SCHEDULED`;
  audit actions `reminder.scheduled`, `reminder.rescheduled`, `reminder.cancelled`.
- M5-P3 (#40): the WhatsApp Cloud API provider and its webhooks (FR-MSG-03; spec R7, R12, R13,
  R15; AC6). `MESSAGING_PROVIDER=whatsapp_cloud` sends approved templates through Graph API
  `v26.0` (standard-library HTTP, 10 s timeout) with our message ID echoed back in every status;
  Meta's error codes map to `MSG_*` (throttling and outages retried, the rest permanent, a timeout
  never resent). `GET /webhooks/whatsapp` answers Meta's challenge for our verify token; `POST`
  checks `X-Hub-Signature-256` on the raw body before anything else (401, nothing stored), stores
  each body once redacted to IDs and statuses (`webhook_events`, migration `0016`, kept 7 days)
  and processes it in a job: statuses only move forward, and a status proves an unknown outcome
  was delivered. An hourly job re-runs stuck events and counts unconfirmed messages
  (`v_message_health.unconfirmed_24h`). New settings `WHATSAPP_*` (all required with the WhatsApp
  provider), error codes `WH_VERIFY_FAILED`, `WH_RATE_LIMITED`, `WH_UNMATCHED`,
  `MSG_PROVIDER_AUTH`, `MSG_PROVIDER_REJECTED`. `docker-compose.yml` now passes the messaging
  settings of P2 and P3 to the containers.
- M5-P2 (#40): messaging through a `MessagingPort` (FR-MSG-01, 02, 04; FR-APT-06; spec
  reminders-and-messaging R5-R8, AC4, AC7; prescriptions R14, R15). A booking or reschedule for a
  patient who allows WhatsApp enqueues a confirmation in its own transaction; issuing a prescription
  whose link is `PENDING` enqueues the link (`rx_ready`, or `rx_updated` for a revision). The worker
  sends each at most once: the `messages` row (migration `0015`) is written with a unique
  idempotency key before the provider is called, a refusal is retried, and an unknown outcome
  (timeout, crash mid-call) is `FAILED` with `MSG_OUTCOME_UNKNOWN` and never resent. Consent is read
  again at send time; a link more than 24 hours old, or without consent, is `EXPIRED` and audited
  as SYSTEM. Templates live in `adapters/messaging/templates.yaml` (en and hi), checked at worker
  start; variables are typed, so nothing clinical can be sent, and the signed link is never stored.
  Phone numbers on messages are Fernet-encrypted. Only the console provider exists so far (refused
  in production). New: `v_message_health`, settings `MESSAGING_PHONE_KEYS` and
  `RX_LINK_SEND_WINDOW_HOURS`, error codes `MSG_OUTCOME_UNKNOWN`, `MSG_NO_CONSENT`,
  `MSG_NOT_APPLICABLE`, audit action `prescription.link_expired`; dependencies `cryptography`
  50.0.2 and `pyyaml` 6.0.3 (and `types-pyyaml` for mypy).
- M5-P1 (#40): the job queue and the background worker (NFR-13; spec reminders-and-messaging R9-R11,
  R9a-R9e, R11a; AC3, AC8-AC11; ADR-0005). A `jobs` table (migration `0014`) saved in the same
  transaction as the change that needs it. The worker, a new `worker` container on the API image
  (non-root, read-only root filesystem, no capabilities), claims due jobs with `SKIP LOCKED` in a
  short transaction that is committed, with the attempt counted, **before** the handler runs: no
  row lock is held across a handler, and a worker that dies mid-job still uses an attempt. Failed
  jobs retry after 1, 5, 15 and 60 minutes, then go `dead`; a reaper recovers jobs from dead
  workers (or kills them at `max_attempts`); a job whose clinic is suspended is `cancelled`. A
  repeated `dedupe_key` is ignored only while the first job is queued, running or done, so cancelled
  work never blocks it. Jobs with no clinic are limited by the database to system kinds. The first
  real job purges refresh tokens and patient links 30 days after they expired and finished jobs
  after 30 days (dead ones after 90), recording one `retention.purged` audit event. The worker's
  health check reads a heartbeat file in a tmpfs that it rewrites only after a poll that reached
  the database. New: `make worker`, `v_job_health`, settings `WORKER_POLL_SECONDS` and
  `WORKER_BATCH_SIZE`, error codes `JOB_HANDLER_ERROR`, `JOB_LOCK_EXPIRED`, `JOB_CLINIC_SUSPENDED`.
- M5 (#40) opened: the messaging and reminders spec is Approved. See docs/milestones/M5-messaging-and-reminders.md.
- M4 (#38) complete: visits and digital prescriptions, P1–P6 below, in PR #39.
- M4-P6 (#38): the consultation screen and the keyboard-first prescription builder (FR-VIS-02,
  03, 05; FR-RX-01..06, 09; spec §6, D2, D6; NFR-09; decisions 1A–6A). On the doctor's own queue
  row *Start* opens `/visits/{id}`: the patient's earlier visits (with *Repeat*), notes and
  vitals, and the builder. One entry row, then Tab and Enter, adds each medicine; frequency takes
  `101`, `1-0-1`, S, O or C; suggestions are the doctor's favourites and the clinic's own history
  (a favourite brings its whole line); *More* edits form, strength, quantity, preparation and
  storage phrases, warnings and notes. Everything autosaves with the revision guard, and a
  change from another tab stops saving and offers *Reload*. *Review and issue* previews the
  patient page in English or Hindi; afterwards *Print*, the QR code of the patient link with
  *Copy link*, and *Revise*. Front desk sees "Prescription issued" on the queue row and prints
  from it or from the patient profile, which also lists the visits for clinical roles. API:
  `GET /api/v1/prescriptions/{id}/preview` and two content-free queue fields (contract 0.18.0).
  New dependency `qrcode` 1.5.4 (the QR image, in the browser). Also fixed: the main navigation
  marked every item as the current page.
- M4-P5 (#38): patient prescription links and the patient page (FR-RX-07, 08; spec R9–R13, R19,
  R20, AC2, AC3; decisions 1A–6A). Issuing version 1 creates the chain's link; revisions reuse it
  and the page shows the latest version with "Updated by your doctor on …". `/p/{token}` asks for
  the last 4 digits of the patient's phone (five wrong answers lock the link until the clinic
  resets it), then shows one card per medicine in English or Hindi (a switch on the page), the
  doctor's text as written, at 360 px and about 147 KB on a first visit. Tokens are HMAC-SHA256
  with rotating keys (`PATIENT_LINK_SIGNING_KEYS`); staff with `RX_PRINT` get, reset and replace
  links. `scripts/inspect_link_token.py` reads a token offline. Also: each prescription records
  the printed layout it was issued with (`layout_version`), so a later layout change never
  alters it. Migration `0013`, contract 0.17.0.
- M4-P4 (#38): printable prescription PDFs, front desk printing included (FR-RX-04, 06; spec R8,
  R16, R18, R20, D6, AC8, AC10; decisions 1A-5A; ADR-0012). `GET /api/v1/prescriptions/{id}/pdf`
  renders a version on its first download, in-house with WeasyPrint and vendored Noto Sans and
  Noto Sans Devanagari fonts, stores it write-once in blob storage (local `blobs` volume; an
  S3-compatible adapter tested against an in-process fake, wired in M6) and serves the stored
  file afterwards, so concurrent first downloads cause one render. The PDF has the letterhead,
  the doctor's registration, the patient, every line with its instructions, advice, the follow-up
  and the footer, on A5 or A4 (new clinic setting `rx_paper_size`). Labels and dosage phrases come
  from an English and Hindi phrasebook (the Hindi to be reviewed by a clinician, L-07); the doctor's
  text prints as written. New permission `RX_PRINT` (every role): front desk prints the current
  version and finds it with `GET /api/v1/patients/{id}/prescriptions` (no content). New codes
  `RX_NOT_ISSUED`, `RX_PDF_BUSY`, `RX_PDF_FAILED`; audit `prescription.pdf_downloaded`. The API
  image gains Pango, HarfBuzz and fontconfig. Migration `0012`, contract 0.16.0.
- M4-P3 (#38): favourites, templates and medicine suggestions (FR-RX-05, FR-RX-10; spec R7, AC5;
  decisions 1A-5A). Each doctor keeps favourites (one line with its usual instructions) and
  templates (lines, advice, a follow-up interval), named uniquely and saved with a `revision`.
  `GET /api/v1/medicine-suggestions?q=` suggests the doctor's favourites, then medicine names this
  clinic has issued, ranked by distinct visits; nothing else is ever suggested. Draft lines carry the
  favourite and the draft the template they came from; issuing counts each use once. New codes
  `RX_NAME_TAKEN`, `RX_LIBRARY_FULL`. Migration `0011`, contract 0.15.0.
- M4-P2 (#38): prescriptions (FR-RX-01..03, 06, 09; spec R4-R6, R14, R17, R20; decisions 1A-6A).
  A visit has one prescription chain: the doctor creates a draft, saves it whole with its
  `revision` (medicines with dose, frequency and timing codes, preparation and storage phrases,
  advice, a follow-up date), and issues it. Issuing freezes it with the doctor and clinic as
  printed, the patient's language and a pending-delivery marker (`PENDING` or `NOT_CONSENTED`;
  nothing is sent until M5). An issued version never changes (`409 RX_NOT_DRAFT`, enforced by
  database triggers as well); revising makes version n+1 and issuing it supersedes the old one.
  The consultation view includes the visit's prescriptions and each history visit's medicines.
  Migration `0010`, contract 0.14.0.- M4-P1 (#38): visits (FR-VIS-01..03, 05; spec prescriptions R1-R3, R16, R17; decisions 1A-6A).
  The doctor starts the visit of an appointment in consultation (`POST /api/v1/visits`), records
  the chief complaint, findings, diagnosis, notes and vitals (`PATCH` with the `revision` seen,
  `409 VIS_STALE` otherwise) and completes it, which also completes the appointment. 24 hours
  after completion the visit is locked (`409 VIS_LOCKED`) and takes addenda only; addenda are
  append-only in the database. `GET /api/v1/visits/{id}` returns the consultation view (visit,
  addenda, patient, last 10 visits) and `GET /api/v1/patients/{id}/visits` the history in pages.
  Doctors and owners read, only the visit's doctor writes, front desk sees nothing. Each clinical
  read writes one audit row for the view; no clinical text reaches logs or audit metadata.
  Migration `0009`, contract 0.13.0.- M3 (#36) complete: appointments and the daily queue, P1-P5 below, merged in PR #37 (17 Oct 2026).
- M3-P5 (#36): the appointment and queue screens (FR-APT-01, 03, 05; FR-QUE-01, 03, 04; D27-D32).
  `/queue` is the live board: one doctor's day (a doctor sees their own), refreshed every 5 s,
  rows in token or slot order with the next step as one click (*Arrived*, *Start*, *Complete*)
  and *No-show*, *Cancel*, *Reschedule* in a menu. *Book* takes at most three interactions (AC6);
  *Add walk-in* one patient pick. Each action is reported with the patient and the time.
  `/settings/schedule` (owners) edits weekly hours, leave, extra sessions and the booking mode,
  and lists booked sessions a change kept. The patient profile lists their appointments. Two new
  Playwright journeys: AC6 and AC4.
- M3-P4 (#36): the live queue (FR-QUE-03; spec R12, D23-D26). `GET /api/v1/queue` sends a strong
  `ETag` (a hash of the body) and answers a matching `If-None-Match` with a bodiless `304`, through
  the web origin too. The web app gets `apiGetConditional`, a polling module (every 5 s, paused
  while the tab is hidden, 30 s after an error) and a `useQueue` hook for P5's queue board. The
  queue stays `no-store`. Contract 0.12.0; a Playwright check of the 304 through the web origin.
- M3-P3 (#36): the daily queue (FR-QUE-01, 02, 04; spec R9-R11, D17-D22).
  `POST /api/v1/appointments/{id}/transitions` takes `{from, to}`: `from` must be the current status,
  so a stale tab cannot move a patient who has already moved (`409 QUE_INVALID_TRANSITION`, AC3).
  Transitions happen on the session's day; a no-show once it has started (`409 QUE_WRONG_TIME`).
  `POST /api/v1/queue/walk-ins` adds a walk-in to the running or next session today, arrived at
  once (`409 QUE_NO_SESSION` when there is none). `GET /api/v1/queue` lists a day's sessions with
  their appointments, patients and waits. Audit action `appointment.status_changed`; contract 0.11.0.
- M3-P2 (#36): booking, cancel and reschedule (FR-APT-03..05, FR-APT-07; spec R3-R8, D10-D16).
  `POST /api/v1/appointments` books a patient into a session: the next token in token mode, a
  free slot in slot mode. A session row lock serialises bookings and partial unique indexes back
  them, so two parallel requests for the last place give one 201 and one 409. Tokens are never
  reused after a cancellation. `POST .../cancel` takes a reason; `POST .../reschedule` moves a
  booking to any open session in one transaction, linking the new appointment to the old.
  `GET /api/v1/appointments/{id}` returns the status history, and
  `GET /api/v1/patients/{id}/appointments` a patient's appointments. Sessions a leave or schedule
  change leaves with bookings are now `CLOSED` to new ones (or resized when only the capacity
  changed), and slots show `available`. New codes `APT_ALREADY_BOOKED`, and the existing `APT_*`
  codes are now raised. Migration `0008`, contract 0.10.0. No confirmation message until M5.
- M3-P1 (#36): doctor schedules and sessions (FR-APT-01, FR-APT-02; spec appointments R1-R4,
  R14-R20). The owner sets a doctor's weekly blocks with `PUT /api/v1/clinic/doctors/{id}/schedule`
  (ops during onboarding with `PUT /api/v1/ops/clinics/{id}/doctors/{id}/schedule`). Times are the
  clinic's wall clock. An end at or before the start is the next day, and a block lasts 15
  minutes to 12 hours, so 13:00-10:00 is `422 SCH_INVALID_BLOCK` while 23:00-01:00 is accepted.
  Overlap is checked across midnight and from Sunday into Monday (`409 SCH_OVERLAP`).
  Whole-day leave and extra sessions are added and removed under `.../schedule-exceptions`.
  `GET /api/v1/sessions?date=` generates a date's sessions the first time it is read. It is
  idempotent: concurrent reads create one set, and a session belongs to the date it starts on. It
  lists slots in slot mode and the next token in token mode.
  No change drops a booking: affected future sessions without bookings are removed, and booked ones
  come back as `kept_sessions`. Clinics have a `booking_mode` (`TOKENS` by default). Changing it is
  refused while a block lacks the new mode's value (`409 SCH_MODE_INCOMPATIBLE`).
  New permission `SCHEDULES_MANAGE` (owners), audit actions `schedule.changed`,
  `schedule.exception_added` and `schedule.exception_removed`, migration `0007`, contract 0.9.0.
  `make seed` gives every seeded doctor a Monday-Saturday 10:00-13:00 schedule.
- M2-P5 (#21): the patient screens (FR-PAT-01..06, FR-MSG-05). A header search (`/` focuses it)
  looks patients up by phone, code or name start, one request per pause in typing, with masked
  phones in the list; `/patients?q=` lists the matches. The Register patient drawer shows the
  guardian field, and calls the phone the guardian's, once the age is under 18 on the clinic's
  date; a phone the clinic already has lists the family on it, to use one of them or register a
  new family member (`confirm_new`). The profile `/patients/{id}` shows the code, the phone in full
  for dialling and an in-place edit that sends only what changed; another clinic's patient reads
  "Patient not found". The Messages panel tells "not asked", "declined" and "allowed" apart,
  records consent with a read-aloud script, confirms an opt-out and then offers only "Opt back
  in". The Create clinic wizard takes an optional patient code prefix. The web API client sends
  PUT and PATCH (with CSRF), query strings and cancellable requests. No API or contract change.
- M2-P5: the first Playwright journey (`apps/web/e2e/patients-duplicate-phone.spec.ts`,
  TESTING.md §3): `make e2e` runs it in the official Playwright image against the seeded stack, and
  the CI `smoke` job runs it on every PR. `@playwright/test` 1.64.1 (dev only). `make smoke` also
  checks that `/patients` and the patient API refuse visitors without a session.

- M2-P4 (#21): ops CSV patient import (FR-PAT-08, FR-OPS-02, spec R8).
  `POST /api/v1/ops/clinics/{id}/patient-imports` takes the raw file as `text/csv` (UTF-8, at most
  2 MB and 5,000 rows, columns `name, phone, sex, dob_or_age, guardian_name, language`). It is a dry
  run unless `?dry_run=false`. The report gives spreadsheet row numbers, counts, the column and a fixed
  reason for each invalid row, and possible duplicates, never a cell's value or an existing patient's
  identity. A commit re-checks everything under the clinic lock (as registration does), imports valid
  rows in file order with consecutive codes and consent "not asked", skips rows whose phone and name
  match an existing patient or an earlier row (so a re-run is harmless), imports and flags rows that
  only share a phone (families), writes one `patient.imported` audit row each and the checklist's
  `patients_imported_at`. Blank sex is `UNDISCLOSED`; dates are ISO or day-first. A file that cannot
  be read is `422 PAT_IMPORT_INVALID` with the problems; over 2 MB is `413`. 5,000 rows import in about
  2 s (batched inserts: `PatientRepository.add_many`, `AuditWriter.record_many`). Contract 0.8.0.
  Sample file: `scripts/fixtures/patients-import-sample.csv`.
- M2-P3 (#21): consent, opt-out and opt-in (FR-PAT-05, FR-PAT-06, FR-MSG-05). `PUT /api/v1/patients/{id}/consent`
  records whether the patient may be messaged on WhatsApp and SMS, with who and when (the guardian's
  answer for a minor); "asked and declined" is told apart from "never asked". `POST .../opt-out` stops all
  messages and is idempotent; `POST .../opt-in` is the explicit way back and takes the new consent, so
  re-submitting a form cannot undo an opt-out (AC5). Editing consent while opted out is `409 PAT_OPTED_OUT`.
  The patient body gains `whatsapp_allowed`, `sms_allowed`, `opted_out_at` and `consent_recorded_by`.
  Each change is an audit row (`patient.consent_changed`, `patient.opted_out`, `patient.opted_in`) with the
  flags and `given_by`, never a name. The patient row is read `FOR UPDATE` so an opt-out and a consent edit
  cannot interleave. Contract 0.7.0.
- Tests and CI can no longer hang: `pytest-timeout` (pinned, dev only) fails any API test that runs longer
  than 120 s with every thread's stack, and every CI job has a `timeout-minutes` limit. Added after a
  deadlocked test (a thread barrier whose second thread was never started) stalled a run for half an hour.

- M2-P2 (#21): patients over HTTP (FR-PAT-01..04). `POST /api/v1/patients` registers (phone normalised
  to E.164, the guardian rule for under-18s, a clinic code like `SC-0001`); `GET /api/v1/patients?q=`
  looks up by phone, code or name prefix (at most 20); `GET` and `PATCH /api/v1/patients/{id}` read and
  correct one. Registering a phone the clinic already has is `409 PAT_PHONE_EXISTS` with up to 10
  candidates, and `confirm_new` registers another person on it. Registration locks the clinic row
  first, so two simultaneous registrations of one new number have one winner and codes stay gap-free;
  a refusal takes no code. Contract 0.6.0.
- M2-P2: `patient.created` and `patient.updated` audit events (the code, or the changed field names;
  never a name or a phone number), the onboarding checklist's first-patient time, the clinic-local
  "today" for ages, and `patient_code_prefix` on clinic creation (ops may choose it; otherwise it is
  derived from the name) and in `Clinic` responses.
- M2-P2: `make seed` adds six synthetic patients to `sample-clinic` (a family sharing a phone, a child
  with a guardian, an adult known only by age, a Hindi-speaking patient), once.

- M2-P1 (#21): the patient model (FR-PAT-01, 03, 05, 06): `Patient` with the guardian rule for
  under-18s (the phone is the guardian's), `Age` computed from a date of birth or a recorded age,
  consent and opt-out state, clinic-scoped codes (`ME-0142`) allocated from a counter on the clinic
  that is locked while a number is taken, and the pure lookup classification (phone, code, name
  prefix). Migration `0006` adds the `patients` table with its lookup indexes and gives every
  existing clinic a code prefix derived from its name. `PAT_GUARDIAN_REQUIRED` is mapped to 422.
- M2-P1: a 10,000-patient lookup test (spec AC4) that times phone, code and name-prefix lookups
  through the repository and plans their SQL with sequential scans disabled, a 40-registration
  concurrency test for gap-free codes, and tenancy cases for patients in the permanent suite.
- Patients spec Approved (3 Oct 2026, decisions D1–D6): the minor's contact of record is the
  guardian's phone, registration is race-free by locking the clinic row, the age model, the code
  prefix rules and the lookup rules are specified.

- Planning pack: PRD, CLAUDE.md, AGENTS.md, TASKS.md, SPECS.md, architecture, data model, API
  design, debugging guide, error catalogue, runbook, security and compliance notes, ADR-0001 to
  ADR-0009, feature specs for M1–M5, and the repository skeleton.
- Local PostgreSQL service in `docker-compose.yml` and base `Makefile` targets (M0-P1).
- `NEXT_STEPS_PLAN.md`: approved M0 implementation plan with workflow prerequisites and progress log.
- ADR-0010: issue-driven workflow, one commit per logical change, rebase merges, CODEOWNERS approval.
- `.gitattributes`: LF line endings in the index and working tree on every platform (M0-P1).
- `docs/specs/identity-and-tenancy.md` Approved; M1 plan (`NEXT_STEPS_PLAN.md`) and design notes
  (`docs/milestones/M1-identity-tenancy-audit.md`); M1-P1 active (#19).
- M1-P1 (#19): domain model — `Clinic` (`ONBOARDING → ACTIVE ↔ SUSPENDED`, I1), `Doctor` (I3),
  `User`, `ClinicMembership` with roles and the last-owner rule (R9); `PhoneNumber` (E.164,
  masked) and `EmailAddress` value objects; domain codes `CLN_OWNER_REQUIRED`,
  `CLN_INVALID_TRANSITION`.
- M1-P1: `IdPort` with a UUIDv7 generator; repository and unit-of-work ports.
- M1-P1: migration `0002` (`clinics`, `users`, `clinic_memberships`, `doctors`); SQLAlchemy models,
  `TenantScopedRepository`, repositories and unit of work; permanent tenancy suite in
  `tests/tenancy/`; models-vs-migrations drift test.
- M1-P1: coverage gate ≥ 80% on `domain/` + `application/` in `make test-api` and CI (NFR-14).
- M1-P2 (#19): sign-in by email or phone (FR-AUTH-01) with Argon2id hashing (argon2-cffi 25.1.0),
  constant-time handling of unknown accounts, and lockout for 15 minutes after 5 consecutive
  failures (FR-AUTH-04, `AUTH_LOCKED` 423 with `Retry-After`).
- M1-P2: sessions (FR-AUTH-02): 15-minute HS256 access JWT (PyJWT 2.15.1) and 14-day rotating
  refresh token stored as SHA-256; replaying a rotated token revokes the whole family
  (`AUTH_REFRESH_REUSED`); sign-out revokes the family. `POST /api/v1/auth/sign-in`, `/refresh`,
  `/sign-out` in `contracts/openapi.yaml` 0.2.0.
- M1-P2: `HttpOnly` path-scoped cookies `me_access`, `me_refresh` and a `me_csrf` double-submit
  token checked on every unsafe `/api/*` request with session cookies (`AUTH_CSRF_INVALID`).
- M1-P2: migration `0003` (users credentials and lockout; `refresh_tokens`); clock port; request
  validation with `REQ_VALIDATION_FAILED` / `details.fields`; domain error → HTTP status mapping.
- M1-P2: settings `JWT_SIGNING_KEY` (≥ 32 characters, required), `ACCESS_TOKEN_TTL_SECONDS`,
  `REFRESH_TOKEN_TTL_SECONDS`; `make seed` with synthetic local demo users; RUNBOOK §17
  (locked-out account).
- M1-P3 (#19): authorisation on every route (FR-AUTH-03). Each route declares an access policy
  (`@public`, `@authenticated`, `@clinic(Permission.X)`, `@ops`) and one `before_request` hook
  enforces it; `create_app` refuses to start if any route has none, and an undeclared route is
  refused rather than served (default deny).
- M1-P3: the PRD §8.1 permission matrix as domain data (`Permission`, `ROLE_PERMISSIONS`,
  `permissions_for`); an owner with a linked doctor profile also gets `CLINICAL_WRITE`.
- M1-P3: every request re-reads the session, the user and the membership (R7), so sign-out ends
  access at once (`AUTH_SESSION_EXPIRED`) and a deactivated member or disabled user is refused on
  their next request (`AUTH_ACCOUNT_DISABLED`, AC4). New reads
  `RefreshTokenRepository.is_family_live` and `MembershipRepository.list_staff`.
- M1-P3: clinic resolution (R6) from the single membership or `X-Clinic-ID`; ambiguous, malformed
  and foreign values all answer `PERM_CLINIC_REQUIRED` (400). New codes `PERM_DENIED` (403),
  `PERM_CLINIC_REQUIRED` (400) and `CLN_SUSPENDED` (403); ops users are refused on clinic routes
  and clinic staff on ops routes (R10).
- M1-P3: `GET /api/v1/me` (user, memberships with clinic status, role and permissions) and
  read-only `GET /api/v1/clinic`, `/clinic/doctors`, `/clinic/doctors/{doctor_id}`,
  `/clinic/staff` in `contracts/openapi.yaml` 0.3.0 with the `X-Clinic-ID` parameter and a
  `me_access` cookie security scheme; sign-in and refresh bodies now carry the same membership
  shape. Lists return `{"items": [...]}` and are unpaginated by design at this size.
- M1-P3: HTTP tenancy suite (`tests/tenancy/test_http_isolation.py`) proving AC3 end to end, with
  a guard that fails when a new clinic route taking a resource ID has no cross-clinic case.
- M1-P4 (#19): append-only audit log (FR-AUD-01, FR-AUD-02). `audit_events` (migration `0004`)
  records who did what, to which record, when, with the `request_id` and a salted HMAC of the
  caller's IP; `metadata` holds IDs and enums only. Rows are written through the same unit of
  work as the change, so a failed audit insert fails the change (spec R11).
- M1-P4: the database refuses to rewrite history — two triggers reject `UPDATE`, `DELETE` and
  `TRUNCATE` with `AUD_APPEND_ONLY` for every non-superuser role (AC6); lifting the guard is an
  approved, recorded procedure (RUNBOOK §18). A dedicated least-privilege database role remains
  on the M6-P1 list as defence in depth.
- M1-P4: recorded actions — `auth.signed_in`, `auth.sign_in_failed` (known accounts only),
  `auth.signed_out`, `auth.refresh_reused` and `staff.role_changed`.
- M1-P4: `PATCH /api/v1/clinic/staff/{membership_id}` (owners, `STAFF_MANAGE`) changes a member's
  role (FR-ORG-04, AC5); the last active owner cannot be demoted (`409 CLN_LAST_OWNER`), a no-op
  change records nothing, and the new role applies to the member's next request. Contract 0.4.0.
- M1-P4: `v_clinic_activity` support view (FR-OPS-04): per-clinic staff counts, last sign-in and
  7/30-day event counts, with no clinical column.
- M1-P4: setting `AUDIT_IP_SALT` (≥ 32 characters, required) and `IpHasher`; RUNBOOK §18
  (reading the audit log), DEBUGGING §5.3b ("who changed this?").
- M1-P5 (#19): ops onboarding (FR-OPS-01): `POST/GET /api/v1/ops/clinics`,
  `GET /api/v1/ops/clinics/{id}`, `POST /ops/clinics/{id}/doctors` and
  `POST /ops/clinics/{id}/staff-invites`. Ops only (R10); the clinic is named in the path.
- M1-P5: single-use staff invitations (FR-ORG-04). An `INVITED` membership carries the digest of
  a 32-byte secret with a 7-day expiry; the acceptance URL is returned once.
  Public `GET /api/v1/auth/invites/{token}` and `POST .../accept` let the invitee set a password
  (≥ 12 characters, a domain rule) and are signed in; accepting an owner's invitation activates
  an `ONBOARDING` clinic (I1). New codes `CLN_MEMBER_EXISTS` (409), `CLN_SLUG_TAKEN` (409),
  `CLN_INVITE_INVALID` (404), `CLN_INVITE_EXPIRED` and `CLN_INVITE_USED` (410).
- M1-P5: owner management (FR-ORG-01/02/04): `PATCH /api/v1/clinic`, `POST /clinic/doctors`,
  `PATCH /clinic/doctors/{id}`, `POST /clinic/staff`, and `PATCH /clinic/staff/{id}` now takes a
  role, a status (`DEACTIVATED` only), or both. A doctor profile links only to an active member
  without one already.
- M1-P5: `onboarding_checklists` (migration `0005`) records the first time each step happens and
  never overwrites it (FR-OPS-04, spec R12), which is the G4 measurement; new audit actions
  `clinic.created`, `clinic.activated`, `clinic.updated`, `doctor.added`, `doctor.updated`,
  `staff.invited`, `staff.accepted`, `staff.deactivated`. Contract 0.5.0 (17 paths);
  setting `PUBLIC_BASE_URL` is now validated (absolute, https when deployed) and RUNBOOK §10
  carries the real onboarding commands.
- M1-P6 (#19): web sign-in (FR-AUTH-01, FR-AUTH-04): `/sign-in` with one identifier field and a
  password, the API's own message with its Ref, a lock that says how long to wait and disables the
  button, and an allow-listed `?reason=` (session ended, ended for safety, account deactivated).
  `/invite/[token]` accepts a staff invitation and signs the invitee in; for an invitation to an
  existing account it asks for that account's current password (see Fixed).
- M1-P6: clinic choice and the dashboard shell (FR-AUTH-03, spec R6, R10). `/select-clinic` for
  people in several clinics, a header switcher shown only to them (`X-Clinic-ID`, per tab, last
  choice remembered as `mediease.clinic_id`), navigation filtered by permission, sign-out, a
  no-access state, a suspended-clinic screen, and an empty `/queue`. `/ops` is a placeholder for
  platform staff; the Create clinic wizard is planned separately. `/` now redirects to `/queue`.
- M1-P6: the API client sends POST with `X-CSRF-Token` (from `me_csrf`), `X-Clinic-ID`, path
  parameters, 204 responses and `Retry-After`; an expired access token is refreshed once, with the
  refresh shared per tab and serialised across tabs by a Web Lock (refresh tokens are single use).
- M1-P6: the proxy sends a visitor with no `me_csrf` cookie to `/sign-in?next=…` (a hint, not a
  security check); `make smoke` checks the sign-in page and that redirect.
- M1-P6: `make seed` adds a second synthetic clinic, `sample-clinic-two`, with the demo doctor as a
  member of both, and is now idempotent per clinic (an already-seeded database gains only the new
  clinic).
- CI (#19): the web `npm audit` gate blocks on production dependencies (`--omit=dev`); the
  full-tree audit is non-blocking (see Changed).

- M1-P7 (#19): the ops console (FR-OPS-01, FR-OPS-04, spec §6). `/ops` lists every clinic with its
  status, start time in the clinic's own zone, which onboarding steps happened and the time from
  start to first invitation; `/ops/clinics/new` is the Create clinic wizard (clinic → doctors →
  owner invitation) with the elapsed onboarding time from the checklist, field errors beside their
  fields, and the acceptance link shown once with a Copy button. `?clinic=<id>` continues a clinic
  that is still being set up. Web only; the API is unchanged.

### Fixed
- Web tests (#38): the patient search's "/" shortcut test pressed once before its listener was
  attached under a loaded run; it now presses until the search has the focus.
- Web (#38): the booking drawer's patient search lost the focus after the jsdom 30.1.2 bump, failing
  CI's web job on `main` and the M4 PR. `Drawer` and `Dialog` now focus a field marked
  `data-autofocus` once the dialog is open (DEBUG_JOURNAL 2026-10-18).
- Web tests that checked where focus moved before the effect that moves it had run, which failed
  about one run in four under load (SignInForm, AcceptInviteForm, the Create clinic wizard).
- CI (#21): the secrets scan failed on `main` after the M1 merge and on PR #22. The reviewed
  gitleaks false positive (the synthetic test password) was fingerprinted by its M1-branch commit,
  and rebase-merging gave that commit a new SHA on `main`. `.gitleaksignore` now names the commit`s
  SHA on `main` (and keeps the old one for clones that still have the branch), with a note on why
  fingerprints must be re-pointed after a rebase merge.
- Security (spec R13, contract 0.5.1): accepting a staff invitation for an account that already has a
  password used to overwrite that password and sign the caller in, so an owner who invited another
  clinic's user could take over the account. It now requires the account's current password,
  never changes it, shares the sign-in lockout (`401 AUTH_INVALID_CREDENTIALS`, `423 AUTH_LOCKED`)
  and records `account: new | existing` on `staff.accepted`. The web invitation page asks for the
  current password accordingly.

### Upgrade notes
- M1-P2: existing local `.env` files need `JWT_SIGNING_KEY` of at least 32 characters (copy the
  line from `.env.example`); otherwise `make up` stops with `CFG_INVALID`.
- M1-P4: existing local `.env` files need `AUDIT_IP_SALT` of at least 32 characters (copy the
  line from `.env.example`); otherwise `make up` stops before starting a container, because
  compose requires the variable.
- `.github/CODEOWNERS`: default owners for every path (M0-P1, W-6).
- API package `mediease_api` (M0-P2): `pyproject.toml` with pinned runtime and dev dependencies;
  typed `AppSettings` + `load_settings()` that fail fast on invalid config (`CFG_INVALID`, naming
  each rejected field); structlog JSON logging for app and framework records with `request_id`
  in contextvars; `X-Request-ID` middleware (safe inbound IDs echoed, otherwise a ULID; access log
  with route template and `duration_ms`); error envelope with `REQ_NOT_FOUND`,
  `REQ_METHOD_NOT_ALLOWED` and `SYS_UNEXPECTED`; `GET /health`; Flask app factory (`create_app`)
  and gunicorn `wsgi` entrypoint; 31 unit and integration tests.
- `Makefile` targets `install-api`, `test`, `test-api`, `lint`, `typecheck` (M0-P2).
- Database readiness (M0-P3): SQLAlchemy 2 engine (psycopg 3) behind a `DatabaseCheck` port;
  `GET /ready` runs `SELECT 1` within a 2-second budget and returns 200 or 503
  `READY_DB_UNAVAILABLE` / `READY_DB_TIMEOUT`; `ready.check_failed` warning log.
- Alembic with an empty baseline revision `0001`; `migrations/env.py` reads the settings (M0-P3).
- Minimal non-root API `Dockerfile` (`python:3.12.15-slim-trixie`, gunicorn `--preload`) (M0-P3).
- Compose `migrate` (one-off `alembic upgrade head`) and `api` (healthcheck `/ready`) services;
  `make up` builds and starts db → migrate → api; `make migrate` (M0-P3).
- Contract tests validating `/health` and `/ready` against `contracts/openapi.yaml`; real-PostgreSQL
  integration tests for readiness and migrations; 55 tests in total (M0-P3).
- Web app (M0-P4): Next.js 16 App Router project in `apps/web` (TypeScript strict, ESLint, Tailwind 4),
  exact versions in `package-lock.json`, Node 24.21.0 in `.nvmrc`.
- API types generated from `contracts/openapi.yaml` (`npm run gen:api`, `make contract`) with a
  drift gate (`make contract-check`, CI) (M0-P4).
- Web API client `src/lib/api/client.ts`: `X-Request-ID` on every call, 5 s timeout, typed
  `ApiError`; web-side codes `WEB_API_UNREACHABLE` and `WEB_API_BAD_RESPONSE` (M0-P4).
- Same-origin proxy: `/api/*`, `/health`, `/ready` rewritten to `API_INTERNAL_URL` (ADR-0006);
  security headers with a per-request nonce CSP (M0-P4).
- `/status` page: healthy, degraded and API-down states, each with "Ref: <request_id>" (M0-P4).
- `make install-web`, `test-web`, `dev-web`; `make lint typecheck test` cover API and web; CI web
  job enabled with Node from `.nvmrc` (M0-P4).
- Container images (M0-P5): multi-stage, non-root API and web images with digest-pinned bases,
  Debian security updates applied and package managers removed from the runtime stage; web
  liveness route `/livez`.
- Full compose stack (M0-P5): `web` service after `api` is healthy; `migrate`, `api` and `web` run
  with a read-only root filesystem, no capabilities and `no-new-privileges`. `make smoke`
  (`scripts/smoke.sh`) checks the running stack, including those properties.
- CI gates (M0-P5): image build + Trivy scan, fresh-clone smoke test, gitleaks secrets scan,
  `pip-audit`, `npm audit`, import-linter layer contracts, API coverage gate ≥ 90%; `make audit`.
- Dependabot for pip (`apps/api`), npm (`apps/web`) and Docker base images (M0-P5).

### Verified
- M0-P1 closed: `db` starts healthy, `select 1` returns 1 in UTC, `down` keeps `pgdata`, and an
  empty `POSTGRES_PASSWORD` is refused before any container starts (#6).
- **M0 — Foundation closed** (#14): a fresh clone with an empty volume runs
  `cp .env.example .env && make up` to `db`, `api`, `web` healthy and `migrate` exited 0 in 77 s;
  `make smoke` passes; CI is green on the PR.

### Changed
- Workflow (ADR-0011): one issue, one branch (`m<milestone>/<issue#>-<slug>`) and one PR per
  milestone; every phase is committed to the milestone branch and the PR stays a draft until the
  milestone is done. Supersedes ADR-0010's per-phase issue, branch and PR. `CLAUDE.md`,
  `AGENTS.md`, `CONTRIBUTING.md`, the PR template and `/close-phase` updated.
- `DATABASE_URL` must use the `postgresql+psycopg://` scheme; anything else fails start-up with
  `CFG_INVALID` (M0-P3).
- `CLAUDE.md`: new "Commit Standards"; "Git Workflow" now issue → branch → PR with no direct pushes
  to `main`, pushes only with permission and merges only by authorised maintainers; Docker start-up
  order declared with `depends_on` (`api` waits for `migrate`).
- `AGENTS.md`, `CONTRIBUTING.md`, PR template, `TASKS.md`, M0 design notes updated to match.
- M0-P3 now includes a minimal API `Dockerfile` so the `migrate` service can run before P5.
