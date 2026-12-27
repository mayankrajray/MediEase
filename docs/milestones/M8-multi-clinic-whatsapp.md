# M8 — Multi-clinic WhatsApp and consolidated billing: design notes

| Field | Value |
|---|---|
| Status | Designed 20 Oct 2026 (developer's decisions below). 27 Dec 2026: the phases that need no partner (P5, P6, P1) started on issue #122, branch `m8/122-billing`. Each phase is designed in detail and approved at its start |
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
