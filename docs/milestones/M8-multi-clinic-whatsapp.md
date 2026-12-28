# M8 — Multi-clinic WhatsApp and consolidated billing: design notes

| Field | Value |
|---|---|
| Status | Designed 20 Oct 2026 (developer's decisions below). 27 Dec 2026: the phases that need no partner (P5, P6, P1) started on issue #122, branch `m8/122-billing`; with *Draft a month* and credit notes, merged in PR #123 on 28 Dec 2026. P2-P4 wait for L-08. Each phase is designed in detail and approved at its start |
| ADR | ADR-0014 (Proposed) |
| Covers | FR-BIL-WA-01..02; PRD v1.1 C5 |
| Exit criterion | Two clinics, each on its own number, send and receive independently; one month's usage of each appears on that clinic's MediEase invoice only, and matches the provider's report |
| Outside dependencies | A BSP partner account with a partner-paid model (L-08, new); MediEase's own business verification and website for that partnership; for testing before then, Meta's development mode with test accounts |

## Decisions already taken (20 Oct 2026)

1. **One consolidated invoice:** subscription + actual WhatsApp usage + MediEase's markup on usage.
2. **No Meta partner programme for MediEase:** partner with a BSP's partner-paid model instead
   (ADR-0014).
3. **STOP is per clinic:** a STOP to a clinic's number opts the patient out at that clinic only.

## What exists (M5) and what changes

| Area | M5 | M8 |
|---|---|---|
| Sender | One `MessagingPort` built at start-up from `WHATSAPP_*` settings | A connection per clinic, looked up by the sender for each job; the M5 settings become the platform's fallback connection |
| Onboarding | None | Owner-only Embedded Signup (or the BSP's onboarding) from clinic settings |
| Templates | `templates.yaml`, one approval | Provisioned per connection from `templates.yaml`; sends blocked until approved for that account |
| Webhooks | One endpoint; parser drops account and phone number IDs; STOP across clinics | Same endpoint (or the BSP's); events routed by account and phone number ID; per-clinic STOP; account, template, quality and disconnection events |
| Credentials | `WHATSAPP_ACCESS_TOKEN` | Platform: app or partner keys. Per clinic: encrypted token (Fernet, the `MESSAGING_PHONE_KEYS` pattern), rotation, revocation marks only that connection disconnected |
| Cost | `messages.cost_millipaise`, ops monthly report | Append-only `messaging_usage` ledger, billing periods, invoices, reconciliation |

## Data (planned)

| Table | Key columns | Notes |
|---|---|---|
| `whatsapp_connections` | clinic_id, provider, waba_id, phone_number_id (unique), display_phone, token_encrypted, status (`PENDING`, `CONNECTED`, `ACTIVE`, `DISCONNECTED`, `ERROR`), quality_rating, messaging_limit, connected_by, connected_at | Tenant-scoped; one active connection per clinic |
| `whatsapp_templates` | clinic_id, connection_id, key, version, language, provider_template_id, status, rejected_reason | Tenant-scoped; filled by a provisioning job |
| `messages` | + `connection_id` (nullable: the fallback) | Existing |
| `messaging_usage` | clinic_id, connection_id, message_id, category, billable, event_at, billing_period (YYYY-MM, clinic zone), provider_cost_millipaise, markup_millipaise, price_version | Append-only (triggers like `audit_events`); one row per billable event, unique per message |
| `billing_periods`, `invoices`, `invoice_lines` | clinic_id, period, status (`OPEN`, `CLOSED`, `ISSUED`, `PAID`), lines: subscription, WhatsApp usage, markup | Tenant-scoped; an invoice reads only its clinic's ledger |
| `subscription_plans`, `clinic_subscriptions` | plan, price, markup rate, valid from | Platform plan data plus each clinic's plan |

## Flows

1. **Connect:** the owner opens *Connect WhatsApp* → the BSP or Meta signup popup → the server
   receives the account and phone number IDs and an authorisation code → it exchanges the code
   for the clinic's token, subscribes the app to the account's webhooks, registers the number,
   stores the encrypted connection, audits `whatsapp.connected`, and enqueues template
   provisioning.
2. **Send:** `MessageSender` resolves the job's clinic connection (or the fallback), checks the
   template is approved for it, and sends as today; the message row records the connection.
3. **Receive:** the webhook is verified as today, stored once, and routed by account and phone
   number ID to the clinic; statuses update messages as today; a STOP opts out at that clinic;
   account events update the connection.
4. **Meter:** a delivered, billable status writes one `messaging_usage` row at that day's price
   and markup.
5. **Bill:** at month end, in each clinic's zone, a job closes the period, builds the invoice from
   the subscription and that clinic's ledger only, and compares the totals with the provider's
   report for that account; a mismatch beyond a tolerance is flagged for ops.

## Phases (planned)

| Phase | Builds | Needs the provider |
|---|---|---|
| P1 | Connections table, encrypted credentials, per-clinic sender lookup with the fallback | No |
| P2 | Onboarding flow (API and owner screen) | Development mode |
| P3 | Per-connection template provisioning and status; account webhooks | Development mode |
| P4 | Webhook routing by account and phone number ID; per-clinic STOP | Development mode |
| P5 | Usage ledger, plans and subscriptions, billing periods, invoices, reconciliation | No |
| P6 | Owner billing page, ops billing console, invoice PDF | No |

## Open for M8's start

- Choose the BSP; confirm its partner-paid terms, prices in India, and how close its API is to
  Meta's Cloud API.
- Markup basis: a percentage of usage, or a fixed amount per message. *Answered 27 Dec 2026:
  a percentage, 20% (Q4 below).*
- Payment collection: invoices first (manual UPI, as PRD §12); automated collection later.
  *Answered 27 Dec 2026: ops mark an invoice paid with the UPI reference (Q8 below).*

## Without the partner (issue #122, 27 Dec 2026)

The phases that need no BSP partner are built first, in the order **P5 → P6 → P1**: invoicing
the subscription is useful on its own, and connections do nothing until something fills them.
P2-P4 and the reconciliation against the provider's own report wait for L-08. Out of scope:
overdue, grace and suspension (FR-SUB-02) and automatic payment.

What exists to build on: plans with limits and the 14-day trial (M6d-P7, spec
`plans-and-trial.md`); each message's `cost_millipaise` from the price table, settled once
delivery is proven (M5-P5, R18); one sender from the `WHATSAPP_*` settings; production runs with
messaging `disabled` (M9-P1). There were no invoices and no stored plan prices.

**Exit for this part:** two seeded clinics each get a month's invoice with their own subscription
and usage lines and nothing of the other's; tenancy tests prove it; the totals match the
messages' recorded costs.

Decisions (developer, 27 Dec 2026), the recommended answers:
- **Q1, connections before the partner:** ops enter a clinic's own WhatsApp Cloud API phone
  number ID and token in the ops console (P1), so a clinic with its own Meta business account
  can send from its number.
- **Q2, prices:** the landing's pilot prices (M10-P1), ₹2,000 / ₹3,500 / ₹5,000 a month for
  Solo / Clinic / Clinic Plus, GST included, stored as data with the date they take effect. PRD
  §12 corrected.
- **Q3, yearly:** monthly invoices only for now; the landing's yearly option is billed later.
- **Q4, markup:** a percentage of the usage cost, 20%, stored with the date it takes effect.
- **Q5, GST:** MediEase has no GSTIN yet, so an invoice says prices include GST and shows no
  tax lines. A tax invoice (GSTIN, SAC, CGST/SGST or IGST) waits for registration.
- **Q6, after the trial:** the first invoice charges by days from the trial's end (18 days of a
  31-day month is 18/31 of the price).
- **Q7, numbers:** one series per Indian financial year, `ME/2026-27/0001`, given at issue, so
  drafts never leave gaps.
- **Q8, issuing:** the month-end job prepares drafts; ops check and issue them; the owner is told
  in the app and by email; ops mark an invoice paid with the UPI reference.

## P5 — Usage ledger and invoices (planned 27 Dec 2026)

**Requirement:** FR-BIL-WA-02; PRD C5; ADR-0014. Back end only: data, the ledger write, the
month-end job, the use cases and their HTTP API. P6 adds the screens and the PDF.

### Data (migration 0045)
- `plan_prices` (platform): `plan`, `effective_from` (date), `monthly_paise` (GST included).
  Seeded with Solo 2,00,000, Clinic 3,50,000, Plus 5,00,000 paise from 1 Jan 2026.
- `usage_markups` (platform): `effective_from`, `basis_points` (2,000 = 20%). Seeded with 20%.
- `messaging_usage` (tenant): `clinic_id`, `message_id` (unique), `channel`, `category`,
  `units`, `cost_millipaise`, `markup_basis_points`, `billing_period` (`YYYY-MM`),
  `recorded_at`. Append-only, with triggers like `audit_events`. One row per message whose cost
  settles above zero.
- `invoices` (tenant): `clinic_id`, `period`, `status` (`DRAFT`, `ISSUED`, `PAID`, `VOID`),
  `number` (null until issued, unique), `plan`, `total_paise`, `issued_at` / `issued_by`,
  `paid_at` / `paid_by` / `paid_reference`, `voided_at` / `voided_by`, plus any warning for ops
  (`unpriced_messages`, `ledger_mismatch`). One invoice per clinic and period, apart from void
  ones. The design's separate `billing_periods` table is folded into `invoices.period`.
- `invoice_lines` (tenant): `invoice_id`, `position`, `kind` (`SUBSCRIPTION`, `WHATSAPP`,
  `SMS`, `MARKUP`), `description`, `quantity`, `amount_paise`.
- `invoice_series` (platform): `financial_year` (`2026-27`), `last_number`, locked at issue.

### Rules
1. **Ledger:** in the transaction that settles a message's cost (the status webhook for WhatsApp,
   the send for SMS), a cost above zero writes one ledger row at that day's markup. Its period is
   the month, in the clinic's zone, when it is written, so a period never changes after it ends.
   A message whose cost is still unknown writes nothing.
2. **Drafts:** an hourly job finds clinics that were `ACTIVE` when a month ended, with no
   invoice for that month, and builds a draft from that clinic's rows only.
   - The subscription line is the plan's price on the month's last day (Q-P5-1), charged by days
     from the trial's end if it ended that month (Q6). A month wholly inside the trial has no
     subscription line.
   - Usage lines sum the month's ledger by channel, at cost, then a markup line; usage from
     before the trial's end is free (Q-P5-3).
   - Each line is rounded to the paisa once. A draft with nothing to charge is not made.
3. **Checks:** the draft records how many of the month's messages are still unpriced, and
   whether the ledger's total differs from the messages' recorded costs, for ops to see.
4. **Issue:** ops issue a draft. It takes the next number in its financial year's series, can no
   longer change, is audited (`invoice.issued`), and the owner is notified in the app and by
   email.
5. **Paid and void:** ops mark an issued invoice paid with the UPI reference
   (`invoice.paid`), or discard a draft (`invoice.voided`); a void month can be drafted again.
   Correcting an issued invoice (a credit note) is later.

### API (contract 0.60.0)
- Ops: `GET /api/v1/ops/invoices?period=` (every clinic, a reviewed cross-clinic read like the
  ops subscription list), `POST /api/v1/ops/invoices/{id}/issue`, `.../mark-paid`
  (`{reference}`), `.../void`.
- Owner: `GET /api/v1/clinic/invoices` and `GET /api/v1/clinic/invoices/{id}` (issued and paid
  only, never drafts).

### Questions for P5
Answered 27 Dec 2026: the recommendation for each (developer).
- **Q-P5-1, a plan change in the month.** Only the current plan and when it changed are stored.
  Recommended: the plan on the month's last day for the whole month; ops see it on the draft and
  can void it. Charging each plan by its days would need a plan history first.
- **Q-P5-2, GST on usage.** The price table excludes GST, and MediEase cannot charge GST without
  a GSTIN. Recommended: usage at the recorded cost plus the 20% markup, under the same "prices
  include GST" note; to confirm with the accountant.
- **Q-P5-3, usage during the trial.** Recommended: free, as the subscription is; the ledger still
  records it.
- **Q-P5-4, SMS.** Recommended: in the ledger and on the invoice as its own line (the fallback
  is off in production until L-03, so it shows only in tests and local data).

### Tests
- Unit: the draft builder (trial by days, plan price on the date, rounding, markup, nothing to
  charge), the financial-year numbering, the status changes.
- Integration (real PostgreSQL): the ledger written once per message from the webhook and the
  sender; the append-only triggers; the job drafting each clinic once with only its own rows;
  numbering under two concurrent issues; issue, paid, void and their audit; the owner never sees
  drafts.
- Tenancy: two clinics' ledgers and invoices never mix, over HTTP and in the repositories.
- Local seed: both sample clinics get priced messages last month and a draft, synthetic and
  idempotent.

### Order of work
1. Migration, domain and repositories for prices, markup, ledger, invoices and the series.
2. The ledger write in the webhook and the sender.
3. The draft builder and the month-end job.
4. Issue, paid, void; the notification; the HTTP API and the contract.
5. Seed, tenancy tests, docs (DATA_MODEL, API, ERRORS, CHANGELOG, TASKS).

**Built (27 Dec 2026):** steps 1-5 on the branch, each pushed (PR #123, draft). Where it departs
from the plan above:
- **Migrations:** 0045 (the tables), 0046 (the month-end sweep is a system job) and 0047 (the
  `invoice.issued` notification kind).
- **The month-end job** is a sweep plus one job per clinic, as the other clinic-wide jobs are: an
  hourly `schedule_invoice_drafts` enqueues `draft_invoice` for each active clinic and the month
  that last ended in its zone, deduplicated by clinic and month. That job drafts only while its
  month is still the one that just ended, so a late or repeated job never redrafts a month ops
  voided.
- **Drafting a month again** is its own ops route, `POST /ops/clinics/{id}/invoices {period}`
  (`invoice.drafted`; 409 `SUB_NOTHING_TO_INVOICE` when the month has an open invoice or nothing
  to charge). The plan said only that a void month "can be drafted again".
- **Rule 3's check** counts, for the month, the delivered (WhatsApp) or sent (SMS) messages
  whose cost is unknown (`unpriced_messages`) and the priced ones missing from the ledger
  (`unrecorded_messages`, logged as a warning), instead of comparing two totals.
- **`invoice_lines`** has no `clinic_id`: it is read only joined to its clinic's invoice, so it
  needs no tenant repository of its own.
- **Ops read every clinic's invoices** through a reviewed cross-clinic lookup (summaries and the
  clinic's name only), as the ops messaging costs do.
- **Codes** use the plans' `SUB_` prefix (`BIL_` is the clinics' own bills); a bad period or
  reference is 422 `REQ_VALIDATION_FAILED`, as everywhere else.
- **The owners' link** in the notice and the email is `/settings/invoices`, the page P6 builds.
  The `invoice.issued` kind appears in everyone's notification settings, as `staff.joined`
  does, but only owners receive it.
- **The seed** moves each sample clinic's trial (local data only) to have ended on the 10th of
  last month; a freshly seeded clinic is otherwise in its trial for all of last month and has
  nothing to bill.

## P6 — The invoice screens and the PDF (planned 27 Dec 2026)

**Requirement:** FR-BIL-WA-02; Q5, Q8. P5 built the data, the month-end drafts and the API; P6 is
what owners and ops see. The developer's mockups draw no invoice screen, so P6 uses the clinic
frame (P5a) and the ops console (M10-P2c) as they are.

### What is there
- The API from P5: ops list, read, issue, mark paid, void and draft again; owners list and read
  their issued and paid invoices. The owners' notice and email already link `/settings/invoices`.
- The receipt PDF (M6d-P4): WeasyPrint, rendered once for each state of the bill and kept in blob
  storage (ADR-0012); staff download it through `fetchPdfAt`.
- The owner's *Plan* page under *Clinic & Team*; the ops console's nav groups (Clinics,
  Applications; *Telemetry*: usage, messaging costs; *Settings*), each item limited to a role.

### The owner's page: `/settings/invoices`
A tab of *Clinic & Team*, after *Plan* (Q-P6-2). Newest month first; each invoice a card with the
month, its number, *Issued* or *Paid on 3 Jan 2027*, the total, its lines, "Prices include GST"
and *Download PDF*. A *How to pay* note gives MediEase's UPI ID (Q-P6-1). Before the first one:
"No invoices yet. MediEase sends the first after your trial ends."

### The ops console: *Billing → Invoices* (`/ops/invoices`)
`OPS_ADMIN` only, as the API already is. A month filter (the latest month with invoices first),
then a table: clinic, number, state, total, checks (unpriced or unrecorded messages shown as a
warning), and the action the state allows: *Issue*, *Mark paid* (asks for the UPI reference),
*Void*, *Draft again* on a void month. A row opens an inspector with the lines and *PDF*, as the
clinics list does. Issuing and voiding ask to confirm.

### The PDF
"Invoice" (not "Tax invoice", Q5), MediEase's name, address and contact (Q-P6-1), the number,
the date issued, the month, the clinic's name and address, the lines and the total, "Prices
include GST.", and *Pay by UPI to …*; a paid one also says *Paid on …*. Rendered once per state
(issued, paid) and kept, as receipts are (Q-P6-3). Ops may preview a draft: rendered each time,
never kept, marked *Draft — not issued*.

### API and settings (contract 0.61.0)
- `GET /api/v1/clinic/invoices/{id}/invoice.pdf` (`CLINIC_MANAGE`) and
  `GET /api/v1/ops/invoices/{id}/invoice.pdf` (ops; a draft gives the preview).
- `GET /api/v1/clinic/invoices` gains `payment`: MediEase's name and UPI ID, for *How to pay*.
- Settings `INVOICE_SELLER_NAME`, `INVOICE_SELLER_ADDRESS`, `INVOICE_SELLER_EMAIL`,
  `INVOICE_UPI_ID` (not secrets; in `.env.example` with invented values; `make config-check`
  shows them). Production values are the developer's.

### Questions for the developer
Answered 27 Dec 2026: the recommendation for each (developer). The values for Q-P6-1 are
the developer's to set on the VM (docs/DEVELOPER_ACTIONS.md, M8).
- **Q-P6-1, MediEase's details on the invoice.** The name, postal address, contact email and the
  UPI ID clinics pay to. Recommended: the four settings above, each shown only when set; you set
  the production values in the VM's `.env` (no real values in the repo).
- **Q-P6-2, where owners find invoices.** Recommended: their own *Invoices* tab after *Plan*,
  which the notice and the email already link. Alternatively a section on the *Plan* page.
- **Q-P6-3, the PDF.** Recommended: rendered once per state and kept, as receipts; a draft
  preview for ops is never kept.
- **Q-P6-4, the UPI reference.** Recommended: the owner sees it on a paid invoice too ("Paid on
  3 Jan 2027, UPI ref …"), so they can match it with their bank; it still never enters the audit
  log.
- **Q-P6-5, a UPI QR code on the PDF.** Recommended: not now; the UPI ID as text. A QR can follow
  once the UPI ID is final.

### Acceptance criteria
1. An owner sees each issued or paid invoice with its lines, total and state, and downloads its
   PDF; never a draft or another clinic's.
2. Ops find a month's invoices, see the checks, and issue, mark paid, void and draft again from
   the console; each asks to confirm or for the reference, and the list updates.
3. The PDF carries the number, the month, both parties, the lines, the total and "Prices include
   GST", and no tax line.
4. `axe` clean at 1366 and 360 px, light and dark, on both screens; patient pages unchanged.

### Tests
- API: the PDF routes (owner, ops, a draft's preview, another clinic's is 404), rendered once per
  state; the `payment` block; the settings.
- Web unit: the owner's page (cards, states, empty, download) and the ops screen (filter, each
  action and its dialog, the checks).
- e2e: on `make seed`'s drafts, ops issue one and mark it paid; the owner sees it and downloads the
  PDF; both screens with axe at 1366 and 360 px, light and dark.

### Order of work
1. Settings, the PDF document and renderer, the PDF routes, the `payment` block, the contract.
2. The owner's *Invoices* tab and page.
3. The ops *Billing → Invoices* screen with its inspector and dialogs.
4. e2e, screenshots for review, docs (RUNBOOK: the monthly invoices; CHANGELOG, TASKS).

**Built (27 Dec 2026):** steps 1-4 on the branch, each pushed (PR #123, draft). Where it departs
from the plan above:
- **No PDF download is audited**, unlike receipts: an invoice holds no patient data, and ops'
  issue, payment and void are audited already.
- **The owner's card shows the issue or payment date**; the plan's wording "Issued" is followed
  by the date.
- **The ops month select lists the months that have invoices**, newest first, instead of every
  month: a month with none has nothing to show.
- **The ops warning names both checks in words** ("1 priced message missing from the ledger; 2
  messages not priced yet"), on the row as an icon and in the inspector as a note.
- **"How to pay" shows only when `INVOICE_UPI_ID` is set**, as Q-P6-1 says; a local `.env` from
  before P6 has none until the four `INVOICE_*` lines from `.env.example` are copied in.

**Added after P6 (27 Dec 2026, the developer's request): *Draft a month*.** A button at the top of
*Billing → Invoices* opens a dialog: a clinic (by name) and one of the 12 months before the current
one in India. It calls P5's `POST /ops/clinics/{id}/invoices` and, on success, shows that month
with the new draft selected. "Nothing was drafted" explains a 409 `SUB_NOTHING_TO_INVOICE`. The
route now refuses the clinic's current month or a later one (422 `SUB_MONTH_NOT_ENDED`, its zone),
which it had accepted: such a draft would charge part of a month and block the month-end job's
draft. The month select still lists only months with invoices. The current plan prices the whole
month, as Q-P5-1 says; there is no plan history to price an older month differently.

## Credit notes (planned and built 27-28 Dec 2026, the developer's request)

**Requirement:** FR-BIL-WA-02; Q8. An issued invoice never changes (rule 4), so a wrong one is
corrected by a credit note that cancels it **in full** (the developer: "a credit note allow only a
full cancellation"), then a new invoice for the month.

**Decisions (the developer accepted the recommendations):**
- **Q-CN-1, numbering:** its own series per financial year, `ME/CN/2026-27/0001`, as clinic bills'
  credit notes have.
- **Q-CN-2, paid invoices:** may be cancelled too. The payment stays recorded; the money is settled
  with the clinic outside MediEase (a refund, or carried to the corrected invoice).
- **Q-CN-3, the reason:** required, 1-200 characters, printed on the credit note and shown to the
  owner; not in the audit log.
- **Q-CN-4, telling the owners:** in the app (`invoice.credited`, owners only) and by email, as
  issuing does.
- **Q-CN-5, the corrected invoice:** drafted by ops with *Draft again* (or *Draft a month*) after
  fixing the cause; nothing is drafted by itself.
- **Q-CN-6, the credit note's content:** the cancelled invoice's lines and total ("Total
  credited"), its number and date, the month, both parties, the reason, and for a paid invoice
  that the payment is settled with the clinic. Rendered once and kept.

**Built** (migration 0048, contract 0.63.0). Where it departs from the plan:
- **The credit note is columns of its invoice** (`credit_number`, `credit_financial_year`,
  `credit_seq`, `credited_at`, `credited_by`, `credit_reason`), not a table of its own: there is
  exactly one per invoice and it always cancels the whole total, so a table would add a tenant
  repository and joins for nothing. `credit_note_series` is its own table.
- **The cancelled invoice's own PDF changes once more**: rendered again for `CANCELLED` and kept,
  it ends "Cancelled in full by credit note … on …" and no longer asks to be paid.
- **Ops' button is *Cancel with credit note…***, on issued and paid invoices; a cancelled one shows
  the credit note in a note with *Credit note PDF* and, when the month has no other open invoice,
  *Draft again*.

## P1 — A clinic's own WhatsApp number (planned and built 28 Dec 2026)

**Requirement:** FR-BIL-WA-01; Q1 (ops enter a clinic's own Cloud API number before the BSP
partner). P2-P4 (Embedded Signup, template provisioning, routing and per-clinic STOP) still wait
for L-08.

**Decisions (the developer accepted the recommendations):**
- **Q-P1-1, billing:** messages from a clinic's own number are billed by Meta to the clinic, so
  they are not on MediEase's invoice (no ledger row, not in the invoice checks); their cost is
  still recorded for ops' reports.
- **Q-P1-2, delivery reports:** the connection keeps the clinic's app secret; a webhook signed
  with it is accepted for that connection's number only. STOP stays cross-clinic until P4.
- **Q-P1-3, templates:** ops confirm they are approved in the clinic's account; a missing one
  fails its message with Meta's error.
- **Q-P1-4, a refused token:** the connection goes to `ERROR`; the clinic's messages fail with
  `MSG_CONNECTION_ERROR` and never fall back to the platform's number.
- **Q-P1-5, production with messaging off:** a clinic's own number sends anyway.
- **Q-P1-6, keys:** `WHATSAPP_TOKEN_KEYS`, apart from `MESSAGING_PHONE_KEYS`.
- **Q-P1-7, the owner:** nothing new on the owner's side until P2.
- **Q-P1-8, tests:** a fake Meta in tests; `MESSAGING_PROVIDER=console` gives a console check and
  console sending for clinics' numbers too, so the local stack and CI never call Meta.

**Built** (migration 0049, contract 0.64.0). Where it departs from the planned data above:
- `whatsapp_connections` has no `provider`, `messaging_limit` or `PENDING`/`CONNECTED` states:
  ops connect only after Meta's check, so a connection is `ACTIVE`, `ERROR` or `DISCONNECTED`.
  `whatsapp_templates` waits for P3.
- **Replace** disconnects the open connection and adds a new one, so the history stays.
- The webhook reads the phone number IDs from the body before the signature is proven, only to
  choose which connection's secret to check it with (a reviewed cross-clinic read).
