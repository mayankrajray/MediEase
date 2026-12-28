# MediEase — Operations Runbook

Step-by-step procedures for operating MediEase. Each procedure states **when to use it**, the
**steps**, and **how to confirm** it worked. Production procedures become live in M6; local ones
work from M0.

Severity levels: **SEV1** patient data at risk or clinics cannot work · **SEV2** a core feature
(booking, Rx, reminders) degraded · **SEV3** minor or single-clinic issue.

---

## Contents

1. Local environment reset
2. Deploy a release
3. Roll back a release
4. Migration failed
5. Restore the database
6. Dead or stuck jobs
7. Messaging provider outage
8. WhatsApp template rejected or quality rating dropped
9. Webhooks failing
10. Onboard a clinic (pilot)
11. Offboard a clinic / export data
12. Patient data request (access, correction, erasure)
13. Secret exposure
14. Key rotation (patient-link signing key)
15. Suspected data breach
16. Break-glass production database access
17. Locked-out staff account
18. Read the audit log
19. Google sign-in and patient accounts (M6a-P3)
20. Account emails: Mailpit locally, the SMTP provider in production (M6a-P4)
21. Notifications in the app (M6a-P7)
22. Appointment reminders and bookings to move (M6a-P8)
23. Patient app links (M6b-P1)
24. The public clinic page and booking requests (M6b-P4)
25. Clinic applications (M6c-P1)
26. Fees and the public fee (M6d-P1)
27. Bills and credit notes (M6d-P2)
28. Payments, refunds and dues (M6d-P3)
29. Receipts and receipt links (M6d-P4)
30. The daily collection (M6d-P5)
31. Reports attached to visits (M6d-P6)
32. Plans, the trial and limits (M6d-P7)
33. The assistant's model (M7a)
34. Prescription uploads and ClamAV (M7b)
35. Checking real configuration (M7c-P6)
36. Web push keys, delivery and the phone test (M7e-E3, E5)
37. Import a clinic from CSV files (M9-P1)
38. Production on Google Cloud (M9-P1)
39. Backups and the restore drill (M9-P1)
40. Clinic usage and the usage evidence (M9-P4)
41. Alerts: the uptime check and the watch (M9-P2)
42. Log review for personal data (M9-P3)
43. Patient data requests: export and erasure (M9-P3)
44. Onboarding rehearsal: a test clinic end to end in under 60 minutes (M9-P5)
45. Monthly invoices to clinics: check, issue, mark paid (M8-P5, P6)
46. A clinic's own WhatsApp number (M8-P1)
47. Clinic details and doctors: the owner's Clinic tab (issue #131)

---

### 1. Local environment reset
**When:** local database is in a bad state.
```bash
make down
docker volume rm mediease_pgdata   # destroys LOCAL data only
make up && make seed
```
**Confirm:** `/ready` returns 200; a seeded user can sign in:
```bash
curl -si -H 'Content-Type: application/json' \
  -d '{"identifier":"owner@sample-clinic.example","password":"MediEase-demo-2026"}' \
  localhost:8000/api/v1/auth/sign-in        # 200 + Set-Cookie me_access, me_refresh, me_csrf
```
`make seed` (M1-P2, extended in M1-P6) creates two synthetic clinics and the ops user, all with the
demo password above (local only; `--password` overrides it):

| Clinic | People |
|---|---|
| `sample-clinic` | `owner@`, `doctor@`, `desk@sample-clinic.example` |
| `sample-clinic-two` | `owner@sample-clinic-two.example`, and `doctor@sample-clinic.example` again as a second membership |
| `sample-family-clinic` (M6a-P6) | `owner@sample-family-clinic.example` (a practising owner: Owner with a linked doctor profile, so the Owner / Doctor switch shows), `doctor@` and `desk@sample-family-clinic.example` |
| (no clinic) | `ops@mediease.example` |
| `gulmohar-family-clinic` (M10-P4) | patient app: `patient@mediease.example` (Neha Kapoor, at `/sign-in?role=patient`) |

Every seeded doctor gets a Monday–Saturday 10:00–13:00 schedule (15-minute slots, or 40 tokens in token mode), once,
so `GET /api/v1/sessions?date=<a weekday>` has sessions to show. On `/queue` (M3-P5) the front desk books with *Book*,
adds walk-ins and moves patients through the day; the owner edits hours, leave and extra sessions
on `/settings/schedule`. Outside 10:00–13:00 add an extra session there to have a session running now. `sample-clinic` also gets six synthetic patients, once (while it has none): Asha, Arun and Meera Rao
share the phone `+919000000101` (Meera is 6 and registered with Asha as guardian), Bina Shah is
known only by age, Chetan Verma prefers Hindi, and Deepa Nair is an adult on her own number. Try
`GET /api/v1/patients?q=9000000101` or register a new person on that number to see the duplicate
flow.

M5-P6: Deepa Nair also gets one overdue follow-up, once (while hers is not pending): a visit
10 days ago, completed, whose prescription's follow-up date was 3 days ago, so `/follow-ups` has a
row to try *Book follow-up* on. Ops see the month's messaging costs at `/ops/messaging-costs`.

`doctor@sample-clinic.example` therefore belongs to two clinics: signing in as them shows the clinic
chooser and switcher in the web app.

M10-P2c (issue #102): `make seed` also gives the ops console its history (`seed_ops.py`, once
each): four invented clinics imported through the clinic importer with up to twelve weeks of
visits, prescriptions and bills (`sunrise-care-clinic` on Clinic Plus, `neem-tree-clinic` on
Clinic, `lotus-family-clinic` on Solo, `riverbend-health-clinic` suspended), each with
`owner@`, `doctor@` and (except Solo) `desk@<slug>.example` and the demo password; WhatsApp
messages held back because messaging is switched off, and delivered, priced ones this month; and
one clinic application in each review queue (Waiting, Under review, Decided). Sign in as
`ops@mediease.example` to see them. `--without-ops-history` skips this part. The seed refuses to run unless `APP_ENV=local` and is
idempotent **per clinic**: a clinic that exists is left alone, so a database seeded before
`sample-clinic-two` existed only gains the new clinic (`make seed` again adds
`sample-family-clinic` to an older database).

M10-P4 (issue #106): `make seed` also gives the patient app a signed-in patient
(`seed_portal.py`, once): `gulmohar-family-clinic`, imported through the clinic importer, with
Neha Kapoor's five past visits over six weeks, each prescribed and billed (paid by Cash, UPI,
Cash and UPI, Card, and the latest still due), a follow-up and an appointment three days ahead,
and the notices her app would have shown (each prescription ready, the appointment confirmed).
Sign in on the Patient tab as `patient@mediease.example` with the demo password.
`--without-portal-history` skips this part.

M10-P5a (issue #108): `make seed` also gives `sample-clinic`'s front desk a working clinic
(`seed_desk.py`), written through the clinic importer's writer. Once (while Ravi Menon is
missing): 18 more invented patients on `+9190000002xx` numbers, about six weeks of visits for them
and the six above (not Deepa Nair), each prescribed and billed, most paid by Cash, UPI or Card and
a few still due or part paid; follow-ups due (Bina Shah, Suresh Yadav, Priya Malhotra, Tanvir Ali)
and ahead. On every run, for the patients with no booking from today on: today's queue (one seen,
two arrived, three booked) and three bookings in the coming days. With no session running now
(outside 10:00–13:00) it adds an extra session from about an hour ago for the rest of the day, so
the queue is live; after 23:00 it says so and leaves today alone. `--without-desk-history` skips
this part.

M10-P5b (issue #110): `make seed` also gives the sample doctor a locked consultation
(`seed_doctor.py`, once, while Kiran Joshi is missing), through the same writer: three visits over
about five weeks, each prescribed and paid; the latest, nine days ago, written up in full (notes,
findings, vitals, two medicines), with its follow-up two days ago, that follow-up's WhatsApp
reminder failed, and an addendum. Open it from *My patients* as `doctor@sample-clinic.example`.
`--without-doctor-history` skips this part.

**`make up` fails with `CFG_INVALID ... JWT_SIGNING_KEY`** (or Compose says
`set JWT_SIGNING_KEY in .env`): `.env` was created before M1-P2. Set `JWT_SIGNING_KEY` in `.env`
to at least 32 characters, e.g. the value from `.env.example` or
`python3 -c "import secrets; print(secrets.token_urlsafe(48))"`.

### 2. Deploy a release (M6)
1. Confirm CI is green on the commit and `CHANGELOG.md` is updated.
2. Take an on-demand database snapshot.
3. Run the `migrate` job with the new image tag; wait for exit code 0.
4. Roll `api`, then `worker`, then `web`.
5. Watch: 5xx rate, `/ready`, job queue age for 15 minutes.
**Confirm:** smoke test — sign in, open today's queue, open a test patient link on staging data.

### 3. Roll back a release
1. If the release included a migration, check whether it is backward compatible (the PR must say).
2. Compatible → redeploy the previous image tag for `api`, `worker`, `web`.
3. Not compatible → stop, declare SEV2, restore from the pre-deploy snapshot only with the
   founder's approval (data written since the snapshot will be lost).
**Confirm:** error rate back to baseline.

### 4. Migration failed
1. `docker compose logs migrate` (or the job logs in production). Do **not** start the new app.
2. Alembic migrations run in a transaction; a failed one leaves the schema unchanged. Verify with
   `alembic current`.
3. Fix the migration in a new commit; never edit a migration that has run in production.
**Confirm:** `alembic current` equals `alembic heads`.

### 5. Restore the database (M6)
1. Declare SEV1/SEV2 as appropriate; pause `worker` to stop sends.
2. Restore to a **new** instance from the chosen point in time.
3. Verify row counts and the latest audit events on the new instance.
4. Point `DATABASE_URL` to it; restart `api`, `web`, then `worker`.
5. Check for jobs whose `run_at` passed during the outage — they will send on resume; decide with
   the clinic whether stale reminders should be cancelled.
**Monthly drill:** restore the latest backup to a scratch instance and record the time taken.

**Prescription PDFs (M4-P4).** They are not in the database but in the blob store (local: the
compose volume `blobs`; production from M6: the S3-compatible bucket). Back it up with the
database. A restored database pointing at a file that is missing is not fatal: the next download
renders that version again from its frozen row under the same key (`rx.pdf_missing` in the logs),
so a lost store costs re-renders, never content. Never delete or overwrite an object by hand; the
store is write-once by design.

### 6. Dead or stuck jobs (M5)
1. Is the worker up? `docker compose ps worker` (healthy), `docker compose logs --tail 50 worker`.
   `select * from v_job_health;` shows due, running, stale and dead jobs by kind (DEBUGGING §5.6).
2. Read `last_error_code` in ERRORS.md and fix the cause first.
3. Requeue a dead job once the cause is fixed (the ops console version is M6):
   `update jobs set state='queued', attempts=0, run_at=now(), finished_at=null where id='<id>' and state='dead';`
   It keeps its `dedupe_key`; if a newer live job already holds that key, the update fails on
   `uq_jobs_dedupe_key` and the newer job is the one that will run.
4. `running` jobs with a lock older than 5 minutes belong to a dead worker: the reaper (once a
   minute) requeues them with the attempt counted, or marks them `dead` at `max_attempts`.
5. To pause all work: `docker compose stop worker` (the job in hand finishes, the rest are handed
   back). Start it again to resume; nothing is lost and nothing runs twice.
6. Messages (M5-P2): `select * from v_message_health;`. A `send_*` job that is `dead` with
   `MSG_OUTCOME_UNKNOWN` must **not** be requeued: the provider may already have delivered it, and
   the message row's unique key would refuse a second row anyway. Tell the clinic to call the
   patient if the message mattered. Locally, the console provider writes
   `messaging.console_accepted` to `docker compose logs worker` (variable names only).
7. A `send_rx_link` job that finds a prescription issued more than `RX_LINK_SEND_WINDOW_HOURS` ago
   (24 at most) marks it `EXPIRED` and sends nothing: expected after an outage longer than that.
8. Opt-outs by reply (M5-P5): a STOP (STOP, UNSUBSCRIBE, रोकें, बंद) is applied by the
   `process_webhook_event` job; each opt-out is a SYSTEM `patient.opted_out` audit event with
   source `inbound_message`, and the clinic's `send_opt_out_confirmation` job replies. A
   `webhook_events` row with `WH_STOP_UNMATCHED` opted nobody out (no clinic had messaged that
   number); if the patient asks the clinic, staff opt them out on the patient page. Opting back in
   is always a staff action with fresh consent.
9. Message costs (M5-P5): `GET /api/v1/ops/messaging-costs?month=YYYY-MM` (ops). Prices are
   `apps/api/src/mediease_api/adapters/messaging/prices.yaml`, excluding GST; when Meta changes a
   rate, add an entry with its `effective_from` date (never edit an old one) and deploy. Many
   `unpriced` messages mean an unknown pricing category (`message.unpriced` in the worker log).
**Confirm:** `v_job_health.due` and `stale` fall to 0; message statuses progress.

### 7. Messaging provider outage (M5)
1. Confirm on the provider status page; our logs show `MSG_PROVIDER_UNAVAILABLE`.
2. Jobs retry with backoff automatically — do not requeue manually during the outage.
3. The SMS fallback (`MESSAGING_SMS_FALLBACK_ENABLED=true`, M5-P5) sends one SMS for a follow-up
   reminder whose WhatsApp message ended `FAILED` with a definite non-delivery (an outage counts
   only after the job's last attempt), to patients who consented to SMS. It needs a real SMS
   provider (L-03): with the console provider the worker refuses to start in production. Turning
   it on and off is a worker restart; a fallback job left over after turning it off does nothing.
   Inform pilot clinics if it is used.
**Confirm:** after recovery, `messages` in `QUEUED` drain; failure rate < 5%.

### 8. WhatsApp template rejected or quality rating dropped
1. Rejected: read the rejection reason, adjust wording (utility, no promotional language), resubmit,
   bump `template_version` in `templates.yaml`.
2. Quality dropped: pause broadcasts (P1 feature), review opt-out rates per clinic, reduce
   non-essential sends, and check for duplicate sends in `messages`.
**Confirm:** template status approved / quality rating recovered in Meta Business Manager.

### 9. Webhooks failing
1. Look for `webhook.signature_invalid`, `webhook.verify_failed` or 5xx on `/webhooks/*`.
2. Verify the app secret in the secret store matches Meta's app settings (`WHATSAPP_APP_SECRET`),
   and the verify token matches the one entered in Meta's webhook settings
   (`WHATSAPP_VERIFY_TOKEN`). With either empty the webhook refuses everything.
3. Verify the reverse proxy passes the raw body unchanged and routes `/webhooks/*` to the API.
4. Missed events: Meta retries for a while; stored events that never processed are re-enqueued by
   the hourly `reconcile_messages` job. `select count(*) from webhook_events where processed_at
   is null;` should be near 0. There is no way to ask Meta for a past status (spec R15).
5. Local testing with Meta (M5-P3): run a tunnel to the API, e.g.
   `cloudflared tunnel --url http://localhost:8000` (or ngrok), enter
   `<tunnel>/webhooks/whatsapp` and the verify token in the App Dashboard (WhatsApp >
   Configuration), subscribe to the `messages` field, and set `MESSAGING_PROVIDER=whatsapp_cloud`
   with the five `WHATSAPP_*` values in `.env`. Without Meta, `WHATSAPP_GRAPH_URL` can point the
   adapter at a local fake.

### 10. Onboard a clinic (pilot) — target < 60 minutes
1. Before the visit: collect clinic details, doctor registration numbers, schedules, patient list
   (L-07). Validate the CSV with the import dry run.
2. Create the clinic, its doctors and the owner's invitation. In the browser: sign in as the ops
   user, open **Clinics → Create clinic** and follow the three steps (M1-P7); the page shows the
   elapsed time and the invitation link once. A half-finished clinic is continued from the list
   (**Continue setup**). The same steps as API calls, for scripts and as the fallback (M1-P5):

```bash
# Sign in as the ops account first (RUNBOOK §1 for the local demo users).
curl -s -b jar -X POST -H "X-CSRF-Token: $CSRF" -H 'Content-Type: application/json' \
  -d '{"name":"Aarogya Clinic","slug":"aarogya-clinic","city":"Jaipur","pincode":"302001"}' \
  "$API/api/v1/ops/clinics"                       # 201, status ONBOARDING

curl -s -b jar -X POST -H "X-CSRF-Token: $CSRF" -H 'Content-Type: application/json' \
  -d '{"display_name":"Dr. A. Sharma","qualification":"MBBS","registration_number":"RJ-12345",
       "registration_council":"Rajasthan Medical Council"}' \
  "$API/api/v1/ops/clinics/$CLINIC/doctors"       # 201

curl -s -b jar -X POST -H "X-CSRF-Token: $CSRF" -H 'Content-Type: application/json' \
  -d '{"full_name":"A. Sharma","role":"OWNER","phone":"9000000001"}' \
  "$API/api/v1/ops/clinics/$CLINIC/staff-invites" # 201 with accept_url
```

3. Hand the `accept_url` to the owner **in person or by phone** — it contains a single-use secret,
   is valid for 7 days, and is shown only in that response. A new person sets a password (12 characters
   minimum); a person who already has a MediEase account (invited by a second clinic) enters their
   **current** password instead, which is never changed (spec R13). The clinic becomes `ACTIVE` as
   soon as an owner accepts. If the link is lost or expires,
   invite them again: the new link retires the old one.
4. The owner invites the doctor and front desk themselves from **Team** (`/team`, M6a-P5): an
   invitation to an email address is emailed by the worker (the owner never sees the link), and a
   phone-only one shows its link once to share. **Resend** retires the previous link; a
   deactivated member can be **invited back**. The API is `POST /api/v1/clinic/staff`; ops can
   still invite with the body above and always get the link.
5. Agree the booking mode (slots or tokens, `booking_mode` on `POST /ops/clinics`; `TOKENS` by default)
   and each doctor's weekly hours, then set them (M3-P1). Times are the clinic's wall clock; an end
   before the start is the next day, up to 12 hours a block. Give each block both `slot_minutes` and
   `capacity` if the clinic may switch modes later:

```bash
curl -s -b jar -X PUT -H "X-CSRF-Token: $CSRF" -H 'Content-Type: application/json' \
  -d '{"blocks":[{"weekday":0,"start_time":"10:00","end_time":"13:00","slot_minutes":15,"capacity":12}]}' \
  "$API/api/v1/ops/clinics/$CLINIC/doctors/$DOCTOR/schedule"   # 200; weekday 0 = Monday
```

   `422 SCH_INVALID_BLOCK` names the block (`details.index`) and the reason; `409 SCH_OVERLAP` names the
   pair. Leave and extra sessions are the owner's (`/api/v1/clinic/doctors/{id}/schedule-exceptions`).
6. Import patients (M2-P4). Ask the clinic to save their list as **CSV UTF-8** with exactly these
   columns (any order): `name, phone, sex, dob_or_age, guardian_name, language`; a template with
   synthetic rows is `scripts/fixtures/patients-import-sample.csv`. **In the browser (M9-P3):** ops
   **Clinics → Import patients** on the clinic's row: choose the file, *Check file* (nothing is
   saved), read the rows with a problem or a shared phone, fix the spreadsheet and check again if
   needed, then *Import N patients*; the codes are shown. The same with the API, for scripts:
   dry-run first (the default),
   fix the rows it reports in the spreadsheet (row numbers match it), dry-run again, then commit:

```bash
curl -s -b jar -X POST -H "X-CSRF-Token: $CSRF" -H 'Content-Type: text/csv' \
  --data-binary @patients.csv \
  "$API/api/v1/ops/clinics/$CLINIC/patient-imports"               # 200, report, nothing written

curl -s -b jar -X POST -H "X-CSRF-Token: $CSRF" -H 'Content-Type: text/csv' \
  --data-binary @patients.csv \
  "$API/api/v1/ops/clinics/$CLINIC/patient-imports?dry_run=false" # 200, imported + codes
```

   Use `--data-binary`, not `-d` (which strips the line breaks). Invalid rows are never imported;
   rows matching an existing patient by phone and name are skipped, so running the same file again
   is harmless; rows that only share a phone (families) are imported and listed under `duplicates`
   for the front desk to review. Over 2 MB or 5,000 rows: split the file. Send imports to the API
   origin (`:8000` locally): over 2 MB it always answers `413 REQ_REQUEST_ENTITY_TOO_LARGE`,
   while through the web origin (`:3000`) an oversized file can occasionally surface as a 500 from
   the proxy (issue #30). Consent is "not asked" for every imported patient: the front desk
   records it at the next visit.
7. Book one real appointment; issue one real prescription; confirm the patient link opens.
8. Record consent practice: the clinic's own patient notice is displayed at the front desk.
**Confirm:** `GET /api/v1/ops/clinics/$CLINIC` shows the checklist with `clinic_created_at`,
`doctors_added_at` and `staff_invited_at` set (and `patients_imported_at` after step 6); the elapsed time between the first and last
timestamp is the G4 measurement. Each step is also in `audit_events` (§18).

### 11. Offboard a clinic / export data
1. Written request from the clinic owner.
2. Generate the export (patients, visits, prescriptions as JSON + PDFs) to an encrypted archive;
   share through an expiring link.
3. After the agreed period, delete clinic data using the reviewed procedure; keep audit events per
   retention policy. Record completion in the audit log.

### 12. Patient data request (access, correction, erasure)
The **clinic** is the Data Fiduciary and responds to the patient; MediEase assists.
1. Receive the request via the clinic owner.
2. Access → export that patient's record (`make patient-data ARGS="export …"`, §43). Correction →
   clinic staff edit demographics; clinical corrections are addenda. Erasure → `make
   patient-data ARGS="erase …"` (§43), which keeps the clinical record the clinic must retain and
   removes who the patient is (confirm the retention with counsel, L-04).
3. Log the request and completion date; the statutory response window applies.

### 13. Secret exposure
1. Rotate the secret immediately (database password, JWT signing key, provider tokens, webhook
   secret).
2. Redeploy with the new secret. For JWT key rotation, all sessions end — inform clinics.
3. Search logs/history for use of the old secret; if misuse is possible, go to procedure 15.
4. Remove the secret from Git history only with the developer's approval; rotation is what
   actually protects us.

### 14. Key rotation (patient-link signing key)
Keys are versioned (`kid`) in `PATIENT_LINK_SIGNING_KEYS` (`kid:secret,…`, M4-P5). Put the new
key **first** (it signs new links) and keep the old one after it (it still verifies) for 90 days,
then remove it. Emergency rotation (compromise) removes the old key immediately: every existing
link answers `LINK_INVALID`, and staff use *Replace link*
(`POST /api/v1/prescriptions/{id}/link/replace`), which makes a new link under the new key.
`scripts/inspect_link_token.py <token>` shows which `kid` a token uses, offline.

### 15. Suspected data breach — SEV1
MediEase is the clinic's **Data Processor**: the clinic (the Data Fiduciary) reports to the Board
and its patients; MediEase tells the clinic quickly and helps. The clocks below come from the DPDP
Rules 2025 (Rule 7) and the CERT-In Directions of 28 April 2022; *Counsel* confirms them (L-04).

| Clock (from becoming aware) | Who | What |
|---|---|---|
| At once | The developer | Contain and preserve (steps 1–2); tell the founder |
| Within 6 hours | MediEase, if the incident is reportable to CERT-In | Report to CERT-In (incident@cert-in.org.in) |
| Within 24 hours | MediEase | Tell each affected clinic in writing: what happened, which data and which patients (by count and IDs), when, what is done, a contact. Our target, so the clinic can meet its own deadlines |
| Without delay | The clinic, helped by MediEase | Tell each affected patient (nature, extent, time, likely impact, what they can do, a contact) |
| Within 72 hours | The clinic, helped by MediEase | The detailed report to the Data Protection Board |

1. Contain: revoke access, rotate secrets (§13), block the vector; take the site down
   (`make down`) if data is still leaving.
2. Preserve evidence: logs (`docker compose logs > <file>` before they rotate), audit events,
   a disk snapshot. Do not delete anything.
3. Inform the founder immediately and each affected clinic within 24 hours (table above), with
   what is known; update them as more is known.
4. Support clinics in meeting their notification obligations under the DPDP framework (to the
   Board and affected individuals) — counsel involved from the start.
5. Keep a written timeline: when we became aware, each action, each message sent.
6. Post-incident review within 5 working days; journal entry and control improvements.

### 16. Break-glass production database access
Only for SEV1/SEV2 when no application path exists. Requires the founder's approval, a named
engineer, a time limit, read-only credentials unless a write is essential, and a written record of
every query run. Never export clinical data to a laptop.

### 17. Locked-out staff account (M1-P2)
**When:** a staff member reports "Too many attempts" (`AUTH_LOCKED`).
1. The lock ends by itself 15 minutes after the fifth wrong password (`Retry-After` says how
   long). Advise waiting first.
2. If the user is sure nobody else was guessing, and cannot wait, ops clears the lock (audited
   once M1-P4 lands):
   `UPDATE users SET locked_until = NULL, failed_login_count = 0, updated_at = now() WHERE id = '<user id>';`
3. Repeated lockouts across several accounts in a short time are an attack signal: check
   `auth.sign_in_failed` / `auth.locked` rates and go to procedure 15 if warranted.
4. A sudden `auth.refresh_reused` warning for one user means a refresh token was replayed: the
   session has already been ended; ask the user to sign in again and check the device.
**Confirm:** the user signs in; `users.failed_login_count` is 0.

### 18. Read the audit log (M1-P4)
**When:** a clinic asks "who changed this?", or an incident needs a timeline.

**Owners read it in the app (M6a-P8, FR-AUD-03).** *Audit log* in the owner's menu
(`/settings/audit`) lists the clinic's events newest first, 50 at a time (*Load more*), with the
time in the clinic's zone, the person, the action in words and the record. Filters: a range of up
to 92 days (default the last 7), a category and a person. *Export CSV* downloads the range (at most
20,000 rows) and is itself audited as `audit.exported`. Doctors and the front desk see "The audit
log is for the clinic's owners…". A range that is too long is `AUD_RANGE_TOO_LONG`: choose a
shorter one.

**Ops (no membership) use `make psql`:**

```sql
-- One clinic's recent activity (newest first)
select occurred_at, action, actor_user_id, entity_type, entity_id, request_id, metadata
from audit_events where clinic_id = '<clinic id>' order by occurred_at desc limit 50;

-- Everything one request did, across tables (DEBUGGING §2)
select * from audit_events where request_id = '<request id>';

-- Is this clinic being used at all? (no clinical columns)
select * from v_clinic_activity where clinic_id = '<clinic id>';
```

Rows carry IDs, enums and a salted IP fingerprint only — never names, phone numbers or clinical
content — so this output is safe to quote in a support ticket.

**The table refuses changes.** `UPDATE`, `DELETE` and `TRUNCATE` fail with `AUD_APPEND_ONLY`
(FR-AUD-02). If a correction is genuinely required — a data migration, not a cover-up — it needs
the founder's approval, a written record, and an explicit, temporary lift of the guard inside one
transaction:

```sql
BEGIN;
ALTER TABLE audit_events DISABLE TRIGGER USER;  -- requires the table owner
-- the corrective statement, with its reason recorded in the change ticket
ALTER TABLE audit_events ENABLE TRIGGER USER;
COMMIT;
```

Retention is at least three years (DATA_MODEL "Retention"); monthly partitioning is a post-pilot
step and nothing prunes the table today.

---

### 19. Google sign-in and patient accounts (M6a-P3)
**Locally (no Google client yet, L-09):** `GOOGLE_OIDC_PROVIDER=fake` (the default). Type an
email on `/sign-in` or its patient tab `/sign-in?role=patient` (M10-P3; `/portal/sign-in` forwards there), then press the Google button: the fake signs that
email in as a Google-verified identity. A seeded staff email (`doctor@sample-clinic.example`)
lands on Today; any other email on the staff page gets "No MediEase staff account uses this
Google address"; on the portal any email gets a Google patient account. The API refuses to start
with `fake` when `APP_ENV` is `staging` or `production`.

**With Google (after L-09):** create an OAuth client of type *Web application* in Google Cloud
with the authorized redirect URI `PUBLIC_BASE_URL` + `/api/v1/auth/google/callback` (locally
`http://localhost:3000/api/v1/auth/google/callback`), then set `GOOGLE_OIDC_PROVIDER=google`,
`GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in `.env` and `make up`. Start-up fails with
`CFG_INVALID` if either value is missing.

**A sign-in that bounces back to the sign-in page** carries `?reason=`; the API log has
`google.failed` with `intent` and `reason` for the same request ID (docs/ERRORS.md "Patient
portal and Google sign-in"). Common causes: the 10-minute flow cookie expired (start again), a
redirect URI that does not match the Google client exactly, or a staff address nobody invited.

**A patient forgot their password:** *Forgot password?* on the sign-in page's patient tab opens a dialog that sends the link (M6a-P4, §20; M10-P3); `/portal/forgot-password` does the same. A
Google-only account is emailed a reminder to use *Continue with Google*.

---

### 20. Account emails: Mailpit locally, the SMTP provider in production (M6a-P4)
**Locally:** `make up` starts `mailpit`; the worker sends every verification and reset email
there. Read them at **http://localhost:8025** (nothing leaves the machine). Links point at
`PUBLIC_BASE_URL`.

**An email did not arrive:**
1. `make logs` for `email.failed` (reason and attempt) or `email.skipped` (why it no longer
   applied, e.g. `already_verified`, `no_password`).
2. In `make psql`: `SELECT state, attempts, last_error_code, run_at FROM jobs WHERE kind =
   'send_auth_email' ORDER BY created_at DESC LIMIT 5;`. A `queued` job with a later `run_at` is
   retrying. A `dead` one ended with the code in docs/ERRORS.md "Emailed links".
3. A reset request for an address with no eligible account sends nothing by design (the answer
   is the same 202): check the account exists, is active and has a password.
4. **A staff invitation (M6a-P5).** The owner's *Team* page shows *Sending the email…* until the
   worker has sent it, then *Link expires …*. Look for `email.staff_invite_sent`, or
   `email.skipped email=staff_invite` with `reason` (`not_invited`, `no_email`,
   `not_eligible`), and the jobs of kind `send_staff_invite` as in step 2. The owner can
   *Resend* (3 an hour per member) or invite by phone only to get a link to share.

**Going live (L-11):**
1. Create the Brevo account and verify the sending domain with SPF, DKIM and DMARC.
2. Turn off open and click tracking for transactional mail.
3. Create an SMTP key.
4. Set these, then restart the worker:
   - `EMAIL_PROVIDER=smtp` and `EMAIL_FROM=MediEase <no-reply@<domain>>`;
   - `SMTP_HOST=smtp-relay.brevo.com`, `SMTP_PORT=587`, `SMTP_SECURITY=starttls`;
   - `SMTP_USERNAME` and `SMTP_PASSWORD`.

   `SMTP_SECURITY=none` and `EMAIL_PROVIDER=console` are refused when deployed. To process in
   India instead, point the same settings at Amazon SES in `ap-south-1` (ADR-0016).

### 21. Notifications in the app (M6a-P7)

Staff see a bell in the header with their unread count; it refreshes every 15 seconds.
Notifications are written in the same transaction as the change that caused them (ADR-0017).

**Somebody expected a notification and got none:**
1. **Who is told.** A booking, a move, a cancellation and an arrival or walk-in tell the
   appointment's doctor, and only if that doctor profile is linked to an active member. A failed
   message tells the owners and the front desk. An accepted invitation tells the owners. The
   person who made the change is never told about it.
2. **Their settings.** *Notifications* in the menu (`/settings/notifications`) shows what they
   turned off. In `make psql`: `SELECT kind, enabled FROM notification_preferences WHERE user_id
   = '<user>';` (no row means on).
3. **The rows.** `SELECT kind, title, created_at, read_at FROM notifications WHERE
   recipient_user_id = '<user>' ORDER BY created_at DESC LIMIT 10;`. `make logs` shows one
   `notification.dispatched` per event with `recipients`, `written` and `muted` counts (no
   names).
4. **The patient's WhatsApp** for a booking or a prescription is still the M5 job: see §9 and the
   `send_booking_confirmation` / `send_rx_link` jobs.

Notifications are purged 90 days after creation by the retention job (`purge_expired_auth_and_links`,
whose `retention.purged` log and SYSTEM audit row count `notifications`). Titles never hold clinical text; if one ever
does, handle it as a data-handling incident (§15) and fix the catalogue in
`domain/notifications/notification.py`.

### 22. Appointment reminders and bookings to move (M6a-P8)

A booking gets up to two WhatsApp reminders: the evening before (19:00 clinic time) and a set
number of hours before the visit (default 2). They are `reminders` rows of kind `APPOINTMENT`,
scheduled by the system in the booking's transaction and sent by the `send_reminder` job
(reminders spec R21).

**A patient expected a reminder and got none:**
1. **Who gets them.** Bookings made after M6a-P8 shipped (no backfill), not walk-ins, and only
   patients who allowed WhatsApp at booking (consent is checked again at send time). A reminder
   due less than 60 minutes after the booking, or not before the visit, is not scheduled.
2. **The clinic's settings.** *Appointment reminders* on the Schedule settings page (owners):
   *Evening before* on or off, *Before the visit* 0–6 hours (0 is off). In `make psql`:
   `SELECT reminder_evening_before, reminder_hours_before FROM clinics WHERE id = '<clinic>';`.
   A change applies to bookings made or moved after it.
3. **The rows.**
   ```sql
   SELECT id, status, due_at, revision, error_code, cancelled_at
   FROM reminders WHERE appointment_id = '<appointment id>' ORDER BY due_at;
   ```
   A rescheduled booking's reminders are on the new appointment; the old one's are `CANCELLED`.
4. **The error code.** `REM_APPOINTMENT_CHANGED`: cancelled at send time because the patient had
   arrived or been marked a no-show, or the session was closed by leave or a schedule change.
   `REM_TOO_LATE`: when it could run outside the quiet hours (21:00–08:00) the visit had already
   started, e.g. after a worker outage (reminders that early are not scheduled at all). `REM_CLINIC_PHONE_MISSING`: the clinic has no phone. `SKIPPED_NO_CONSENT`: consent was
   withdrawn (or, for an app user, both reminder switches are off). `SENT_IN_APP` (M7e-E4): no WhatsApp
   consent, and the patient's linked app account was told instead (`patient_notifications` kind
   `appointment.reminder` or `follow_up.due`). A `SENT` reminder shows its message's status (§9; template `appointment_reminder`).

**Staff try to move an appointment reminder:** 409 `REM_FOLLOWS_APPOINTMENT`. Reschedule the
appointment instead; cancelling the reminder is allowed.

**A patient was not told of a clinic cancellation:** only a cancellation with *Doctor unavailable*
or *Clinic request*, for a patient with WhatsApp consent, sends one (template
`appointment_cancelled`). Check the job:
`SELECT state, run_at, last_error_code FROM jobs WHERE kind = 'send_cancellation_notice' AND
dedupe_key = 'appointment_cancelled:<appointment id>';`. A `run_at` at 08:00 is the quiet hours;
the handler skips when the clinic has no phone or consent changed (`make logs`).

**Bookings to move.** A leave, a removed extra session or a new weekly schedule that keeps booked
sessions closes them (`APT_SESSION_CLOSED` for new bookings). The front desk and owners then see:
- a *Bookings to move* tile on Today (only when there are some);
- a banner on the queue under a closed session that still has patients;
- an in-app notification ("Dr. X on leave 24 Oct: 3 bookings to move"), except the person who
  made the change.

The page `/bookings-to-move` (`GET /appointments/to-move`) lists every `BOOKED` or `ARRIVED`
appointment from today in a `CLOSED` session, earliest first, with *Reschedule* and *Cancel*
(*Doctor unavailable* preselected). It is derived, so a booking leaves the list once it is moved
or cancelled; nothing is cancelled automatically.

Both templates need Meta approval (L-02); until then the console provider sends them locally.

### 23. Patient app links (M6b-P1)

A patient account sees a clinic's records only through an active row in `patient_account_links`
(patient portal spec R9). Staff manage it on the patient's profile, card *Patient app*.

**"I can't link" / "the invitation doesn't work":**
1. **Which invite.** An invite works once, for 7 days, and a newer one replaces it; every failure
   reads "no longer valid" (`PRT_INVITE_INVALID`) on purpose. Ask the front desk to choose
   *Invite again* and hand over the new link or QR code (the link is shown only once).
2. **Already linked.** `PRT_ALREADY_LINKED`: the record has another account, or this account
   already has a record at the clinic. Check in `make psql`:
   ```sql
   SELECT id, account_id, method, created_at FROM patient_account_links
   WHERE clinic_id = '<clinic>' AND patient_id = '<patient>' AND revoked_at IS NULL;
   ```
   If the wrong person linked (for example a relative who knew the phone's last digits), staff
   choose *Unlink* on the profile; the record itself is not changed.
3. **From a prescription link.** *Save to my MediEase* needs a verified email (or Google) and the
   last 4 digits again. Five wrong answers lock the link for the prescription page too: unlock it
   from the prescription's link panel (*Unlock link*, M4-P5).

**Removing access at once** (a lost phone, a dispute): unlink from the profile, or in an emergency
`UPDATE patient_account_links SET revoked_at = now(), revoked_by = 'STAFF' WHERE id = '<link>';`
(record it in the incident notes; the app path also writes `patient.portal_unlinked`). The account
sees nothing of that clinic from its next request.

**Dose records on request (M6b-P3b, R54).** A patient's Taken / Skipped marks are theirs alone; no
screen shows them to the clinic. Until the portal's own data-rights screens exist (FR-PRT-10),
support exports or deletes them when the patient asks from the account's own email:

1. Find the account: `SELECT id FROM patient_accounts WHERE email = lower('<email>');`
2. Export: `make dose-data ARGS="export <account-id> --out /exports/<account-id>.json"`. It
   writes a new file under `.exports/` (gitignored, owner-only on Linux; a Windows-mounted
   folder does not keep the mode). Send it to the patient over the support channel, then
   delete the file. Never paste it into a ticket.
3. Delete: `make dose-data ARGS="delete <account-id> --confirm"`; it prints how many were deleted.

Both log only the account ID and a count. The daily purge also deletes records a year after their
course ends (`keep_until`).

**The medicine plan (M6b-P3).** The *Medicines* tab only lays out the doctor's issued lines; a
patient who says it is wrong is shown what the prescription says (the patient page or PDF), and the
clinic revises the prescription if needed. Times of day are the patient's own (*Account*,
`patient_accounts.morning_time` …). Reminder choices are stored in `medicine_reminder_prefs` and,
from M6b-P6, appear under the patient's *Notifications* in the app (no phone alert); they are
deleted when the link ends. Never read or quote a patient's
choices into a ticket beyond their IDs.

**The portal's language (M6b-P2).** Each patient account has a language (`en` or `hi`), chosen
from the switch at the top of every portal screen and kept across devices
(`SELECT language FROM patient_accounts WHERE id = '<account>';`). The signed-out pages follow a
`me_pt_lang` cookie in that browser. A patient who sees the wrong language: the switch fixes it;
nothing for support to change.

### 24. The public clinic page and booking requests (M6b-P4)

**What it is.** `/c/<slug>` shows an `ACTIVE` clinic's published details and free times; a
patient with a verified account asks for a time at `/portal/request`; the request **holds** the
time for the clinic's hold setting (default 2 hours, *Settings → Schedule → Online booking
requests*, 30 minutes to 8 hours) and stays open for up to 4 hours. The hold ends by time alone: no
job lifts it. Front desk see requests under *Booking requests* and as *Held* in the booking drawer;
until P5 they reply by phone, and can book the time themselves with *Book anyway*, which is
audited (`appointment.hold_overridden`).

**A clinic says its page is "not found".** An unknown slug and a clinic that is not `ACTIVE`
(onboarding or suspended) are deliberately the same 404. Check `SELECT status FROM clinics WHERE
slug = '<slug>';`. The slug cannot be changed.

**A patient says the time they wanted is gone.** Normal: someone else's request holds it, or it
was booked. Staff can see holds in the booking drawer (*Held*) and under *Booking requests*;
`SELECT status, hold_expires_at, respond_by FROM booking_requests WHERE session_id = '<id>';`.
Never quote the `reason` or phone into a ticket.

**"Too many attempts" (`PRT_RATE_LIMITED`).** Limits: 60 page reads a minute per address; 5
requests an hour per account, 20 an hour per address, 5 a day per phone number; 5 open requests
per account. The page-read limit is `PUBLIC_READS_PER_MINUTE` (60 in production; `.env.example`
raises it for local runs and CI). **The limits are per patient only when client-address
forwarding is on (A11, ARCHITECTURE §9): `TRUSTED_PROXY_SECRET` on api and web, and
`CLIENT_IP_HEADER` on web naming the hosting edge's header.** Without it every patient shares the
web server's address and the per-address limits apply to all patients together. If the clinic page answers 429 for everyone, wait for the minute to pass
(`Retry-After`), and raise the proxy work before onboarding more clinics. Logs carry
`booking.rate_limited` with the bucket kind only.

**Answering (M6b-P5).** *Booking requests* -> *Accept* (choose the record or create one; it books
the time and links the patient's app), *Propose another time* (the patient accepts or says no
thanks in their app) or *Decline* (a reason the patient sees; the note is for staff only).
"Someone has already answered this request" means another member answered first or the deadline
passed: reload the list. A patient who says a proposal vanished: it expired when its hold ended
(the clinic's hold time); propose again or phone them.

**A request nobody answers.** After `respond_by` it is expired everywhere at once; a sweep every 5
minutes writes `EXPIRED` (`SELECT status, decided_by_type FROM booking_requests WHERE id =
'<id>';`, `decided_by_type = 'SYSTEM'`). Owners see the answered-in-time rate on Today. If
expired requests pile up while the worker is down, they still read as expired; the sweep catches
up when the worker returns.

**Patient notifications (M6b-P6).** A patient sees notices under the bell in the portal: booking
answers, appointments booked, moved or cancelled by staff, a new prescription, and medicine times.
"I was not told": check they are linked to the record (staff profile, *Patient app*) and that the
switch is on (*Account -> Notifications*); a record with no linked account gets no notice in the
app (WhatsApp is unchanged). By IDs only:
`SELECT kind, created_at, read_at FROM patient_notifications WHERE account_id = '<account>' ORDER BY created_at DESC LIMIT 20;`
and `SELECT kind, channel, enabled FROM patient_notification_preferences WHERE account_id = '<account>';`.
Booking emails are `send_patient_email` jobs (`SELECT status, last_error FROM jobs WHERE kind =
'send_patient_email' AND payload->>'account_id' = '<account>';`); they go only to a verified
email. Medicine-time notices come from the `schedule_medicine_due` sweep every 5 minutes, at most
30 minutes late; a worker that was down does not back-fill missed times. Notices are kept 90 days.

**The live token link (M6b-P6, ADR-0019).** Staff copy it from the queue row's menu (*Copy live
link*) and send it by hand; linked patients open it from *My appointments* on the day. It needs
no sign-in and shows only the clinic, the doctor, the token or time, how many are ahead and who is
being seen. It works from the start of the session's day until 2 hours after the session ends,
then says it has expired: copy a new one the next time. It cannot be revoked early (it is signed,
not stored); that is acceptable because it carries no name or clinical detail. "Too many
refreshes": 30 reads a minute per link and 120 per address, and the address is shared unless
client-address forwarding is on (A11, ARCHITECTURE §9).
---

### 25. Clinic applications (M6c-P1)

A clinic or a doctor with their own practice applies at `/apply`, signed out (ADR-0020). The
application waits until the owner opens the emailed link and presses *Confirm my application*;
only then does ops see it under *N applications waiting* on `/ops` and in the reviewer queue at
`/ops/applications` (M6c-P2). The form and the "received" email promise a reply
within 2 working days (D3), so check the list every working day.

**"I never got the confirmation email."** Find the application by reference or by the email the
applicant gives, IDs only in the ticket:
`SELECT id, reference, email_verified_at, submitted_at FROM clinic_applications WHERE owner_email = '<lower-case email>';`
and its job: `SELECT status, attempts, last_error FROM jobs WHERE kind = 'send_application_email'
AND payload->>'application_id' = '<id>';`. Locally the email is in Mailpit. Applying again with the
same email replaces an unconfirmed application (the old link stops working). After 72 hours an
unconfirmed application is deleted with its certificates by the hourly `purge_applications` job.

**"This link is not valid any more."** One answer for a used link, a link replaced by a newer
submission, and 48 hours after applying. If `email_verified_at` is set, the application was
received: nothing to do. Otherwise the applicant applies again.

**"Too many applications."** 3 a day per owner phone or email and 5 per address, counted from the
table over 24 hours (`ONB_RATE_LIMITED`, logged with the bucket kind only). The per-address limit
is shared by every visitor unless client-address forwarding is on (A11, ARCHITECTURE §9).

**A file was refused.** Only PDF, JPEG or PNG, up to 5 MB each, recognised by the file's content:
a Word file or a renamed text file is refused on that doctor's step. Certificates are private
blobs under `applications/<id>/`; never download one into a ticket.

**Possible duplicate** on the ops list means a doctor's registration number is in another
confirmed application or on a doctor of an existing clinic (`duplicate_of` holds the references
or `clinic:<id>`). It is for the reviewer (P2); the applicant is never told.

**Reviewing (M6c-P2, P3).** Reviewers need `OPS_REVIEWER`; clinic set-up needs `OPS_ADMIN`
(`SELECT email, ops_roles FROM users WHERE is_platform_ops;`). To grant a role:
`UPDATE users SET ops_roles = array_append(ops_roles, 'OPS_REVIEWER') WHERE email = '<email>' AND NOT 'OPS_REVIEWER' = ANY(ops_roles);`
(audit the change in the ticket). On `/ops/applications`, open the oldest waiting application,
press *Take for review*, then for each doctor open the certificate, look the registration up on
the council's register, tick both answers and *Mark verified* (or *Mark not verified* with a
note). *Reject…* needs a reason (and a message for *Other*); the applicant is emailed and may
apply again. *Approve and create the clinic* needs every doctor verified: choose the URL name,
booking mode and time zone, correct the address if needed, and approve. The owner gets the
invitation by email; if it does not arrive, check its job:
`SELECT status, attempts, last_error FROM jobs WHERE kind = 'send_staff_invite' AND clinic_id = '<clinic id>';`.
The clinic goes live when they accept.
"Another reviewer has already taken this application" means someone else pressed *Take*; you can
still continue it.

**An ops-created clinic has no public page.** Clinics made with the wizard start unverified. A
reviewer verifies each doctor (`POST /api/v1/ops/clinics/<id>/doctors/<doctor_id>/verify`) and then
the clinic (`POST /api/v1/ops/clinics/<id>/verify`). Changing a doctor's registration number or
council clears that doctor's verification: check it again. Rejected applications are deleted
with their certificates 180 days after the decision (hourly purge).

**Suspending a clinic (M6c-P4).** `OPS_ADMIN` only, from the ops clinic list (*Suspend…*), with a
reason (the note is for MediEase and is not audited). At once: the clinic's page, booking and live
token links stop, staff are refused, and every open booking request is declined with "This clinic
is not taking requests on MediEase at the moment", which the patient sees in the app. **Confirmed
appointments are not cancelled**: ask the clinic to call its patients, or call them, if the
suspension will last past them. *Reactivate* restores everything, including the owner's listing.

**"Why is our clinic not in search?"** The owner's *Directory* page (`/settings/listing`) lists
what is missing: verification, the address, or a verified, visible doctor with weekly hours.
A doctor whose registration number or council was edited needs to be verified again.

**"Our page is not on Google."** Search engines may index a clinic's pages only while it is
discoverable and the owner has left *Let search engines show our pages* on (*Directory*). Check
`GET /api/v1/public/clinics/<slug>` for `"indexable": true` and that the clinic is in
`/sitemap.xml`; crawlers take days to weeks. A doctor missing from the page is hidden, inactive or
not verified.

**"We are listed but not in search (`/find`)."** Search shows a clinic only while it is
discoverable, which the *Directory* page states, and a place filter keeps the same PIN, the same
city and the same PIN district (first three digits) only. A doctor result needs the doctor shown.
Search logs `search.clinics` / `search.doctors` with result counts only (never the words). If
`/public/search/*` gets slow (p95 above 300 ms) or listed clinics pass about 2,000, ADR-0021 says
to add the read model.

### 26. Fees and the public fee (M6d-P1)

The owner keeps the clinic's prices on *Settings → Fees* (`/settings/fees`): services with an
optional default price, and a doctor's own price where it differs (spec billing R1-R12). Doctors
and the front desk can read the page but not change it. Every clinic starts with *Consultation*
and *Follow-up* without prices. Prices are stored in paise; a change applies from now on.

**"The fee on our page is wrong" or "there is no fee".** The public fee is the doctor's price for
the clinic's first active *Consultation* service (their own price, else the default), and it is
shown only while *Show the consultation fee publicly* is on for that doctor (*Directory*). Check
`GET /api/v1/clinic/fees` for the doctor's `price_paise` on the consultation service and
`GET /api/v1/clinic/listing` for `show_fee`. A retired consultation service or no price means no
fee is shown.

**The old fee column.** Migration `0036` copied each doctor's M6c fee (`doctors.fee_paise`) into
their own *Consultation* price and turned `show_fee` on where there was one. `doctors.fee_paise`
is deprecated: nothing writes or reads it, so do not edit it to fix a fee.

**"Another active service already has this name."** Names are unique among active services,
ignoring case. To bring back a retired service whose name has been reused, rename one of them
first. A clinic has at most 100 services (retired ones count): retire and reuse rather than add
one per patient. Audit: `fees.*` actions, category *Billing* (RUNBOOK 18).

There are no tax fields (D3): if a clinic needs GST on its bills, raise it with the developer and
counsel before changing anything.

### 27. Bills and credit notes (M6d-P2)

Bills are made on *Bills* (`/bills`), from a patient's profile, or with *Bill this visit* on a
completed queue row. A draft can change freely. *Issue bill* gives it the next number of the
financial year (`<prefix>/26-27/0001`) and freezes it (ADR-0022, spec billing R13-R30).

**"The bill is wrong."** An issued bill never changes, even for support. On the bill, *Correct
this bill* issues a credit note for the wrong lines (or *Cancel the whole bill*), with a reason.
Then make a new bill. A cancelled visit bill frees the visit for a new one. Do not edit `bills` or
`bill_lines` in the database: the number series and the audit trail would no longer agree.

**"The number jumped" or "two bills have the same number."** Neither should happen: numbers are
taken under the clinic row lock at issue, drafts take none, and a unique index guards the series.
Check `SELECT number, kind, financial_year, seq FROM bills WHERE clinic_id = '<id>' AND status <>
'DRAFT' ORDER BY kind, financial_year, seq;`. Numbering restarts on 1 April.

**"A doctor cannot see a bill."** Doctors see only bills with their own doctor profile. The front
desk or the owner can open it. Audit: `bill.*` actions, category *Billing* (RUNBOOK 18).

### 28. Payments, refunds and dues (M6d-P3)

Payments are taken on the bill page (cash, UPI or card, partial allowed, never more than the
balance). *Dues* (`/dues`) lists who owes, and queue rows show "Dues ₹…".

**"We took the wrong amount."** On the same day, *Void* it on the bill with a reason and take the
right amount. On a later day the payment stays (the day's collection is closed). Issue a credit
note for what was wrong, then a refund (`BIL_VOID_TOO_LATE` says so). "Void the refund first"
means a refund was paid out of that payment.

**"The patient paid too much."** A bill cannot take more than its balance. A credit note leaves it
overpaid (a negative balance shown as "to refund"), and the bill page then offers *Record refund*.

**"Dues look wrong."** Dues are issued bills only: drafts and cancelled bills never count. Check
`SELECT number, total_paise, credited_paise, paid_paise, refunded_paise FROM bills WHERE clinic_id =
'<id>' AND patient_id = '<id>' AND status = 'ISSUED';` and the payments (`SELECT kind, amount_paise,
voided_at FROM payments WHERE bill_id = '<id>';`). Never edit these rows. Audit: `payment.*`.

### 29. Receipts and receipt links (M6d-P4)

*Print bill* on an issued bill opens its PDF: the bill, credit notes, payments and balance on the
letterhead. *Show QR for the patient* gives the receipt link (`/r/<token>`). The patient opens it with
the last 4 digits of their phone, as for a prescription link (spec billing R43-R54).

**"The receipt does not show today's payment."** Each change (a payment, a void, a credit note)
makes a new file on the next download; old files never change. Print again. If one state's file is
missing from storage, the next download renders it again (`receipt.pdf_rendered` in the API log).

**"The patient is locked out of the receipt."** Five wrong answers lock it. *Show QR for the patient*
then *Unlock link* on the bill (audited `patient_link.reset`). Check that the patient's phone number
on their record is right: the last 4 digits come from it.

**"Can we send the receipt on WhatsApp?"** Not yet (D6): it needs a receipt template approved by
Meta (L-02). Share the link or the QR code.

**Storage.** Receipts are blobs under `receipt/<clinic_id>/<bill_id>/s<n>.pdf`, private, and served
only through the API. Back them up with the prescriptions (ADR-0012).

### 30. The daily collection (M6d-P5)

*Collection* (`/collection`) shows what was taken and refunded on a clinic-local day, by mode and by
doctor. *Export CSV* downloads the list (audited).

**"The cash in the drawer does not match."** Compare the *Cash* row with the drawer. The entries list
shows each payment with who took it. A voided entry is not counted. A payment recorded on the wrong
bill today can still be voided and taken again; from tomorrow it needs a credit note and a refund.

**"Yesterday's figure changed."** It cannot: past payments are never edited and voids are same-day
only. Check the day picked, and that the clinic's time zone is right (Settings), since a day is the
clinic's local day.

**Checking the figure by hand.** `SELECT sum(CASE kind WHEN 'PAYMENT' THEN amount_paise ELSE
-amount_paise END) FROM payments WHERE clinic_id = '<id>' AND local_date = '<YYYY-MM-DD>' AND voided_at
IS NULL;` gives the day's net in paise.

### 31. Reports attached to visits (M6d-P6)
32. Plans, the trial and limits (M6d-P7)

A visit's reports are on the consultation screen (*Reports*); the front desk attaches one from the
queue row's menu (*Attach report…*) but cannot open it. PDF, JPEG or PNG only, at most 10 MB, 20 per
visit (spec visit-attachments).

**"The file was refused."** `VIS_FILE_REJECTED` with `reason`: `type` (not a real PDF, JPEG or
PNG, whatever its name; a Word file or a HEIC photo from an iPhone must be saved as PDF or JPEG
first), `size` (over 10 MB: scan at a lower resolution) or `missing`. 413 means far larger than
10 MB.

**"I attached the wrong file."** Its uploader deletes it within 24 hours (*Delete*). After that it
stays, like an addendum; attach the right one beside it. A deletion is audited
(`visit.attachment_deleted`).

**"The patient cannot see the report."** Only the visit's doctor shares it (*Share with patient*),
and the patient's portal account must be linked to that record. A deleted report leaves the portal.

**"Who opened this report?"** Every staff open is audited: *Audit log*, or `SELECT occurred_at,
actor_user_id FROM audit_events WHERE action = 'visit.attachment_opened' AND metadata->>'attachment_id'
= '<id>';`. Portal opens are not audited (portal reads, decision 7A).

**Storage.** Files are private blobs under `attachments/<clinic_id>/<visit_id>/<attachment_id>`, served
only through the API (ADR-0012), backed up with the prescriptions. `visit.attachment_upload_failed`
(503) means storage refused the write: nothing was kept, try again. `visit.attachment_file_kept`
means a deleted report's file could not be removed; the row says deleted so it is never served —
remove the object by hand. `visit.attachment_missing` (error) is a row whose file is gone: restore
it from the backup.

### 32. Plans, the trial and limits (M6d-P7)

Each clinic is on Solo (1 doctor, 2 people), Clinic (3, 5) or Clinic Plus (5, no limit on people);
the owner counts as one person, and an invitation holds its place until accepted or the member is
removed (spec plans-and-trial). Clinics from before plans are on Clinic Plus with no trial.

**"We cannot add a doctor / invite someone."** `SUB_LIMIT_REACHED` names the limit. Either remove
someone (deactivate a doctor; remove a member or a stale invitation on *Team*) or move the clinic to
a bigger plan: ops console → *Clinics* → *Plan* column → choose → *Save plan* (audited
`subscription.plan_changed`).

**"Ops cannot lower the plan."** `SUB_PLAN_TOO_SMALL`: the clinic uses more than the smaller plan
allows (`details.used`). Deactivate doctors or members first.

**The trial.** It starts when the owner accepts the invitation and lasts 14 days. When it ends
nothing stops: the owner sees a notice and the ops list says *Free trial ended*. Payment collection
is not built yet; agree the plan with the clinic and set it. To check by hand: `SELECT plan,
has_trial, trial_ends_at FROM clinic_subscriptions WHERE clinic_id = '<id>';`

### 33. The assistant's model (M7a, ADR-0013, ADR-0024)

- **Which model answers.** `LLM_PROVIDER=console` (the default) answers by rules from the tools'
  own summaries: no key, no network, refused in production. To try Groq locally: set
  `LLM_PROVIDER=groq` and `LLM_API_KEY` (L-10) in `.env`, then `make up`. `LLM_BASE_URL` and
  `LLM_MODEL` override the provider's defaults; `deepinfra`, `openai`, `mistral` (Mistral's own
  API, key from console.mistral.ai) and `nvidia` (build.nvidia.com, an `nvapi-` key) work the same
  way (M7c-P5). After a switch, ask the staff assistant "show today's queue": a reply means the key
  and model work; `AI_UNAVAILABLE` with `assistant.llm_failed status=401` in `make logs` means the
  key is wrong, `status=404` usually a model name the provider does not serve.
- **Staging or production** refuse a real provider until `LLM_PATIENT_DATA_ALLOWED=true`. Set it
  only after the provider contract and the privacy review (SECURITY_AND_COMPLIANCE.md §4) are
  signed off, and add the provider to the sub-processor list. The API fails at start-up with a
  plain `ValueError` naming the setting otherwise.
- **"The assistant is not available"** (`AI_UNAVAILABLE`): find `assistant.llm_failed` for the
  request ID; `status=401` is a wrong key, `kind=TimeoutError` a slow provider (raise
  `LLM_TIMEOUT_SECONDS`, at most 60), other statuses the provider's own outage.
  `AI_PROVIDER_BUSY` is the provider's rate limit: wait, or move to a paid plan.
- **Nothing is stored.** Conversations live in the browser tab; logs never carry their text, so
  a complaint about an answer needs the person's own screenshot (synthetic data only in tickets).

### 34. Prescription uploads and ClamAV (M7b, ADR-0023)

- **What runs.** `upload-worker` (`WORKER_QUEUE=uploads`) claims only the two upload jobs and
  scans with `clamav` (`clamav/clamav:1.5.4`); `worker` (`default`) claims everything else, so a
  slow scan never delays a reminder. `make worker` runs one more `worker` in the foreground, with
  the same `default` queue. Both mount `blobs`; uploaded files live under `uploads/` only while
  they are checked.
- **ClamAV's first start** loads its signatures (a minute or more; the health check allows
  180 s). freshclam inside the container keeps them current; they persist on the `clamav-db`
  volume. ClamAV needs about 1.5 GB of memory. Check it: `make smoke` (*clamav answers the upload
  worker*), or `docker compose exec upload-worker python -c "from mediease_api.adapters.malware.clamd import ClamdScanner as C; print(C(host='clamav', port=3310, timeout_seconds=10).ping())"`.
- **Uploads stuck in "Checking your file".** `make ps`: is `upload-worker` healthy? Its log shows
  `upload.scan_unavailable` while clamd is down; the job retries 1, 5 and 15 minutes apart, then
  rejects the upload `UPL_SCAN_UNAVAILABLE` (never skipped). Anything still checking after 1 hour
  is ended by the sweep (`UPL_ABANDONED`) and its file deleted.
- **"No MediEase code was found"** (`UPL_NO_IDENTIFIER`). Only layout-3 prescriptions (issued from
  M7) carry the code. A photo is read by its QR only (no OCR): ask for a sharper photo of the square
  code, or have the person type the code printed under it.
- **A family member cannot verify.** The last-4 check runs against the prescription's patient link,
  so the clinic must have sent (or opened, *Copy link*) that prescription's link once. Five wrong
  answers end the upload and also count on the link's own lockout, which only clinic staff can
  reset from the prescription.
- **Staff never see uploads.** There is no staff screen or route. To check a case by hand (IDs
  only): `SELECT id, state, rejection_code, access, created_at FROM prescription_uploads WHERE
  account_id = '<id>' ORDER BY created_at DESC;` Rows go 30 days after creation.
- **Live EICAR test.** With the stack up, `make test-api` runs `tests/integration/test_clamd_live.py`
  against `127.0.0.1:3310` (`CLAMD_PUBLISH_PORT`); it skips when no clamd answers.

### 35. Checking real configuration (M7c-P6)
36. Web push keys, delivery and the phone test (M7e-E3, E5)
**When:** after changing `.env`, before a demo, and after every deployment.
Real values live only in `.env` (or the deployment's secret store). Nobody needs to open it to
check it:

```bash
make config-check                       # which adapter each service uses; secrets as set / NOT SET
make config-check LIVE=1                # also calls each real service once, changing nothing
make config-check EMAIL_TO=you@example.com      # sends one test email through the relay
make config-check WHATSAPP_TO=9xxxxxxxxx        # sends Meta's hello_world template
```

| Service | Real when | `LIVE=1` checks | Needs from the developer |
|---|---|---|---|
| WhatsApp Cloud API | `MESSAGING_PROVIDER=whatsapp_cloud` and the five `WHATSAPP_*` values (`disabled`, M9-P1: nothing is sent and each message shows "not sent"; the checks are skipped) | Reads the number's verified name and quality rating with the token | A system-user token (not the 24-hour test token); approved templates (L-02); the webhook registered at `<public API URL>/webhooks/whatsapp` with `WHATSAPP_VERIFY_TOKEN` and subscribed to `messages` (§9 step 5; locally through a tunnel) |
| Email (Brevo) | `EMAIL_PROVIDER=smtp`, `SMTP_HOST=smtp-relay.brevo.com`, port 587, `starttls`, login | Logs in to the relay; sends nothing | `EMAIL_FROM` on the sending domain verified in Brevo (SPF, DKIM, DMARC). A free-mail sender such as an `@gmail.com` address fails Gmail's DMARC when sent through Brevo, so mail can be rejected or land in spam |
| Google sign-in | `GOOGLE_OIDC_PROVIDER=google` and the client ID and secret | Fetches Google's sign-in discovery document | The redirect URI the command prints, registered in the Google Cloud OAuth client; the client and secret are proved only by a real *Continue with Google* |
| The assistant's model | `LLM_PROVIDER` other than `console`, and `LLM_API_KEY` | Asks the model for one word | §33; staging and production also need `LLM_PATIENT_DATA_ALLOWED=true` after the privacy review (L-04) |
| Web push (M7e-E3) | `PUSH_PROVIDER=webpush` and the three `VAPID_*` values | Nothing live yet: the worker checks at start-up that the private key pairs with the public key | §36; a real push needs a device that turned push on (E5) |

A failed live check makes the command exit 1 and names the cause (`HTTP 401 (OAuthException
code 190 …)` is an expired or wrong WhatsApp token; `SMTPAuthenticationError` a wrong SMTP login).
The command prints masked numbers and addresses only, and stores nothing.

**Demo data.** Playwright journeys (`make e2e`) add short extra sessions at the time they run and
fill sessions with synthetic bookings. Never run them against a database used for a demo or by a
design partner. For a clean local demo: reset (§1), `make up`, `make seed`.

**Journeys need the local fakes.** They sign in through the fake Google provider and expect the
console model's fixed answers, as CI does. With `GOOGLE_OIDC_PROVIDER=google` or a real
`LLM_PROVIDER` in `.env` they fail at sign-in or on the reply text. Run them with the API started
as `LLM_PROVIDER=console GOOGLE_OIDC_PROVIDER=fake docker compose up -d --wait api` (a shell
variable overrides `.env` for that start), then `docker compose up -d --wait api` to go back.

### 36. Web push keys, delivery and the phone test (M7e-E3, E5)
**When:** turning push on for an environment, rotating the keys, or a push that did not arrive.
Push needs one VAPID key pair per environment: browsers subscribe with the public key, and the
worker signs every push with the private key. Generate a pair (nothing is stored; it is only in
the output):

```bash
make vapid-keys
```

Put both lines in `.env` (or the secret store) with `PUSH_PROVIDER=webpush` and
`VAPID_SUBJECT=mailto:<an address you read>`, then `make up`. The private key is a secret: never
commit it or paste it into an issue. The worker refuses to start if the two keys are not a pair
(`CFG_INVALID` or `VAPID_PRIVATE_KEY is not the pair`), and refuses `PUSH_PROVIDER=console` in
production.

- **Rotating the pair** makes every existing device useless: browsers subscribed with the old
  public key, so the push services refuse the new signature (`PSH_REFUSED`, 403). Rotate only if
  the private key leaked; people turn push on again on each device.
- **A push did not arrive.** `make logs` and look for `push.sent`, `push.skipped` (with
  `reason`), `push.device_expired` or `push.failed` with the `device_id`. `SELECT kind,
  state, run_at, last_error_code FROM jobs WHERE kind = 'send_push' ORDER BY created_at DESC
  LIMIT 20;` A job at night waits until 08:00 clinic time (quiet hours, web-push R38).
- **Locally** `PUSH_PROVIDER=console` logs `push.console_sent` instead of sending. Real devices
  need HTTPS, so the device test runs through a tunnel (below).
**Real-device test (Android Chrome, through a tunnel).** A phone allows service workers and push
only on HTTPS, so the local web app is reached through a temporary HTTPS address. Nothing about the
stack changes: the browser calls the same origin, which proxies `/api` to the API.

1. Put a pair from `make vapid-keys` in `.env` with `PUSH_PROVIDER=webpush` and
   `VAPID_SUBJECT=mailto:<you>`, then `make up` and `make config-check` (push lines: `webpush`,
   keys set). The worker must reach the internet (it posts to `fcm.googleapis.com`).
2. Start a quick tunnel on the same machine: `cloudflared tunnel --url http://localhost:3000`. It
   prints an address like `https://<words>.trycloudflare.com`; open it on the phone in Chrome.
   Google sign-in will not work through it (its redirect goes to localhost): use the password
   sign-in, e.g. the seeded `doctor@sample-clinic.example` with the demo password. Keep the same
   tunnel for the whole test: a new tunnel is a new address, so alerts must be turned on again,
   and a phone subscribed on the old address still gets alerts whose tap opens the offline page.
3. **Staff alert.** On the phone, as the doctor: Settings → Notifications → *Turn on*, allow
   notifications. On the computer, as `desk@sample-clinic.example`: book that doctor for a
   patient. Between 08:00 and 21:00 IST the phone shows "New appointment · An appointment was
   booked. Open MediEase to see it." (at night it waits until 08:00, R38). Tap it: Chrome opens
   the queue for that day.
4. **Patient alert.** On the phone, sign up at `/portal/sign-up` (or sign in), Account →
   *Pop-up alerts on this device* → *Turn on*. On the computer, link that account to a patient
   (the patient's profile → Patient app → invite; accept the invite on the phone), then book the
   patient: "Appointment confirmed · Your appointment is confirmed. Open MediEase to see it."
   Tap it: My appointments opens (or sign-in first, then My appointments).
5. **Installed app.** Chrome menu → *Install app* (or *Add to Home screen*), open MediEase from
   the home screen, check the switch still shows *On*, and repeat step 3 with the app closed.
6. **Off.** *Turn off* on the phone; the next booking shows nothing on it.
7. Record what was seen (time, which alert, where the tap went) in `docs/milestones/M7e-pwa-push.md`
   §8, then stop the tunnel (Ctrl+C). The address dies with it.

iPhone and iPad (iOS 16.4+) deliver web push only to the app added to the Home Screen; the
switch says so in Safari. That check is still to do when an iPhone is available.

### 37. Import a clinic from CSV files (M9-P1, spec clinic-import)
**When:** loading the demo clinic, or a design partner's people and history, into a database.
The format of each file is in `docs/specs/clinic-import.md`; the bundled demo
(`apps/api/src/mediease_api/delivery/cli/demo_clinic/`) is a complete, invented example to copy.

1. Prepare the folder on your own computer (Excel or Google Sheets → *CSV UTF-8*, one file per
   kind). Use relative dates (`today-3`) so "the last two weeks" stays true on import day.
2. Check it locally first, against your local stack: `make import-clinic DIR=/path/to/folder
   DRY_RUN=1`. Fix what it names (file, line, column), until it says *checked*.
3. On the server, copy the folder to the VM (from the Console's SSH window: *Upload file*, then
   `mkdir -p ~/import && mv ~/*.csv ~/import/ && chmod -R a+rX ~/import`; the import runs as
   the container's own user, which must be able to read the files), and run in `/opt/mediease`:
   ```bash
   make import-clinic DIR=~/import DRY_RUN=1    # check
   make import-clinic DIR=~/import              # write; type the slug when asked
   ```
   Or the bundled demo: `make import-clinic DEMO=1`.
4. The logins and their passwords are printed **once**. Put them in your password manager, then
   clear the terminal (`clear`) and delete the folder: `rm -rf ~/import`.

**Confirm:** sign in as the desk login; *Today*, *Patients*, *Pending follow-ups* and *Bills*
show the imported clinic. A second run with the same slug is refused and changes nothing (R2).
To redo an import, use a new slug; deleting an imported clinic is not supported.

### 37a. Refresh the demo clinic's days (issue #88)
**When:** before a demo, a video or a mentor's walk-through, once the demo clinic has aged (its
upcoming appointments have passed and *Today* is empty). Best on the morning of the day, before
19:30, so today's queue lands in a session that has not ended.

On the VM, in `/opt/mediease`:
```bash
make demo-refresh DRY_RUN=1    # what it would add; writes nothing
make demo-refresh              # write; type kesar-bagh-family-clinic when asked
```
It adds, to `kesar-bagh-family-clinic` only, the bundled demo's invented data counted from today:
- the demo's past visits (prescriptions, bills, payments, follow-ups) on the days after the
  clinic's last completed visit, at most 13 days back;
- today's queue: P03, P05 and P17 arrived, P02 booked, in each doctor's next session;
- the demo's 10 upcoming appointments over the next 6 days, except for a patient who already has
  one from today on.

A second run the same day adds nothing. A patient already booked in that session is left as they
are (`… already booked` in the output). Nothing about the past or today's queue is messaged; the
upcoming appointments get their reminders, as on import. The logins and passwords stay as they
were. Run it when nobody is booking in the demo clinic. Without the demo clinic it stops with
*import it first* and writes nothing.

**Confirm:** as the desk login, *Today* shows four patients, *Pending follow-ups* and *Bills* show
this week's visits, and the doctor's *Appointments* show the coming days.

### 37b. The nightly demo job (issue #92)
**What:** every night at 00:05 IST the `mediease-demo-daily` timer runs `scripts/demo-daily.sh`.
For each slug in `/opt/mediease/demo-clinics.txt` it adds 4 to 8 of the demo's visits (with
prescriptions, bills, payments and follow-ups) on each day since the clinic's last visit, books
today's queue, and keeps the week ahead booked. Thirty days after its first run it creates one
more invented clinic, *Aravali Family Health Clinic* (`aravali-family-health-clinic`), saves its
logins to `/opt/mediease/.demo-logins/aravali-family-health-clinic.txt` (owner-only) and adds it
to the list. It does that once.

**Only demo clinics.** Only the bundled, invented clinics can be refreshed: any other slug is
refused, and so is a demo clinic with a staff member the demo files do not name. A real clinic
listed by mistake is skipped, nothing is written to it, and `OPS_ALERT_EMAIL` gets an alert. The
invented patients' phones start with 5 (no Indian mobile does) and their messaging consent is
off, so nothing is sent to anyone.

**Install** (in `/opt/mediease`):
```bash
nano demo-clinics.txt          # one slug per line, e.g. kesar-bagh-family-clinic
make demo-daily                # what it would add tonight; writes nothing
sudo cp infra/gcp/mediease-demo-daily.service infra/gcp/mediease-demo-daily.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now mediease-demo-daily.timer
systemctl list-timers mediease-demo-daily.timer     # the next run: 00:05
```
**Run it now** (the same as tonight's run): `sudo systemctl start mediease-demo-daily.service`.
**Read it:** `journalctl -u mediease-demo-daily -n 30` ends with `demo-daily: done`; each line
names the clinic and counts only. **Stop it:** `sudo systemctl disable --now mediease-demo-daily.timer`.

### 38. Production on Google Cloud (M9-P1, ADR-0026)
**Shape:** one VM (e2-standard-2, Ubuntu 24.04 x86_64, asia-south1, static IP), the repository in
`/opt/mediease`, the compose stack with `infra/gcp/docker-compose.prod.yml` (Caddy on 80/443,
nothing else published), the `.env` owner-only. Console set-up (project, budget, service account,
bucket, IP, VM, firewall, snapshots) is in the M9 design §6 and the M9 issue.

**First deploy** (in the Console's *SSH* window, which connects through IAP):
1. Docker Engine and the compose plugin from Docker's own repository
   (docs.docker.com/engine/install/ubuntu), then `sudo usermod -aG docker $USER` and reconnect.
   `docker compose version` must be 2.24 or later. `sudo apt-get install -y make`.
2. Swap and security updates: `sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile &&
   sudo mkswap /swapfile && sudo swapon /swapfile && echo '/swapfile none swap sw 0 0' | sudo tee -a
   /etc/fstab`; `sudo apt-get install -y unattended-upgrades`.
3. The code: `sudo mkdir -p /opt/mediease && sudo chown $USER /opt/mediease && git clone
   https://github.com/mayankrajray/MediEase.git /opt/mediease && cd /opt/mediease && git checkout
   <reviewed commit or main>`.
4. Settings: `bash infra/gcp/new-env.sh` writes `.env` with new internal secrets and lists the
   values to fill. Fill them with `nano .env`. For the push pair: `make vapid-keys` (it builds the
   API image first) and copy both lines in. Never paste `.env` anywhere.
5. Start: `make up` (builds the images on the VM, runs the migration, starts everything; the
   first start waits for ClamAV's signatures, a few minutes). `make ps`: every service healthy,
   `migrate` exited 0. Caddy gets the certificate on its first start (`make logs` shows
   `certificate obtained successfully`); DuckDNS must already point at the static IP.
6. Check the real services: `make config-check LIVE=1 EMAIL_TO=<your address>`.
7. Data: RUNBOOK §37 (`make import-clinic DEMO=1`, or your folder).
8. From your own computer: `make smoke-live URL=https://mediease.duckdns.org
   SLUG=kesar-bagh-family-clinic` must end with *Live smoke test passed*.
9. Backups: §39.

**Update to a new commit:** `cd /opt/mediease && git fetch && git checkout <commit>` (read the
CHANGELOG and whether a migration is backward compatible), then `make up` (rebuilds, migrates,
restarts what changed), then `make smoke-live` from your computer. The site is down for about a
minute while the containers restart.

**Roll back:** `git checkout <previous commit> && make up`. If the release ran a migration that
is not backward compatible, stop: restore from the backup taken before the update (§39) with the
developer's approval; data written since is lost.

**Moving to `mediease.care` (December):** point the domain at the static IP (Cloudflare DNS,
*DNS only*, not proxied, so Caddy can get its certificate), set `PUBLIC_HOST` and
`PUBLIC_BASE_URL` in `.env`, add the new redirect URI to the Google OAuth client and a sender on
the domain in Brevo, then `make up`. People turn pop-up alerts on again once (they are tied to the
address).

**Costs and the trial:** the Free Trial stops the VM when the credit or the 90 days run out
(12 Feb 2027) and charges nothing; upgrade to a paid account before then to stay live until
31 Mar 2027. A stopped VM still pays for its disk and IP; to end all charges delete the VM, its
disk and snapshots, the static IP and the bucket.

### 39. Backups and the restore drill (M9-P1)
**What:** every night at 03:00 IST `scripts/backup.sh` writes the database (`pg_dump`, custom
format) and the files volume (`blobs`, a tar.gz) to `gs://$BACKUP_BUCKET/db/` and `/blobs/`, with
the VM's service account. The bucket deletes objects after 30 days. The VM's disk is also
snapshotted daily (kept 7 days) by the Console's snapshot schedule.

**Install the timer** (once, in `/opt/mediease`):
```bash
sudo cp infra/gcp/mediease-backup.service infra/gcp/mediease-backup.timer /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now mediease-backup.timer
sudo systemctl start mediease-backup.service     # the first backup now
journalctl -u mediease-backup.service -n 20      # backup: done (… database, … files)
systemctl list-timers mediease-backup.timer      # the next run
```

**Restore drill** (after the first backup, then monthly): `sudo scripts/restore-check.sh`
restores the newest dump into a scratch database beside the live one, prints live and restored
row counts and the schema version, and drops the scratch database. The live database is only
read. Record the date and the time it took in the M9 design.

**Real restore** (data lost or corrupted; declare it first, §5):
1. `make down`, then keep the broken volume for later study: `docker volume ls` shows
   `mediease_pgdata`.
2. Either restore the disk snapshot from the Console (a new disk from the snapshot, swapped into
   the VM: everything returns to the snapshot's time), or restore a dump:
   ```bash
   gcloud storage cp gs://$BACKUP_BUCKET/db/<db-….dump> /tmp/restore.dump
   docker volume rm mediease_pgdata && docker compose up -d --wait db
   docker compose exec -T db sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --no-owner --exit-on-error' < /tmp/restore.dump
   rm /tmp/restore.dump && make up
   ```
   Files: `gcloud storage cp gs://$BACKUP_BUCKET/blobs/<blobs-….tar.gz> /tmp/b.tgz && docker
   compose exec -T api tar -xzf - -C /var/lib/mediease/blobs < /tmp/b.tgz` needs a writable
   volume; the API container mounts it read-write.
3. `make smoke-live` from your computer; sign in and check the latest visits.

### 40. Clinic usage and the usage evidence (M9-P4, spec ops-clinic-usage)

Sign in as an ops admin (`ops@demo-clinic.example` on the demo; `ops@mediease.example` locally
after `make seed`) and open **Ops console → Clinic usage** (`/ops/usage`). Each clinic
shows when it was last active, its people, visits per week, prescriptions and message delivery,
in counts only. Choose 4, 8 or 12 weeks.

**Evidence for a design partner or the pilot scorecard:** *Download CSV* (top) writes every
clinic; *Details* on a row, then *Download CSV*, writes one clinic's weeks with an all-time line.
The file has clinic names and counts, no patient data, and can be shared as it is.

"Not sent" counts messages held back while `MESSAGING_PROVIDER=disabled`; they are not failures.
Failed messages or dead jobs in the last 7 days show in *Delivery*: see §6 for dead jobs.

### 41. Alerts: the uptime check and the watch (M9-P2)

Two layers, so a problem reaches you before a clinic calls:

| Layer | What it notices | Sends |
|---|---|---|
| **Uptime check** (Google Cloud Monitoring, outside the VM) | `https://<PUBLIC_HOST>/ready` failing from Google's regions: the VM, Docker, Caddy, the certificate, the web app, the API or the database down | Google's own email, at any hour; again when it recovers |
| **Watch** (`scripts/watch.sh`, every 5 minutes on the VM) | The problems below, which the site can have while it still looks up | An email to `OPS_ALERT_EMAIL` through Brevo, only when something changes |

**Set up the watch (once, on the VM, in `/opt/mediease`):**
1. `nano .env`: set `OPS_ALERT_EMAIL=<your address>` (one plain address). Until it is set the
   watch still runs and writes what it finds to its journal, but emails nothing.
2. `make config-check` shows `alerts OPS_ALERT_EMAIL` masked; `make alert-test` sends one test
   email. Check that it arrived (and is not in spam).
3. Install and start the timer:
   ```bash
   sudo cp infra/gcp/mediease-watch.service infra/gcp/mediease-watch.timer /etc/systemd/system/
   sudo systemctl daemon-reload && sudo systemctl enable --now mediease-watch.timer
   sudo systemctl start mediease-watch.service && journalctl -u mediease-watch.service -n 10
   ```
   The journal should end with `watch: all clear`. `make watch` runs the same checks by hand and
   sends nothing.

**Set up the uptime check (once, in the Console):** Monitoring → *Uptime checks* → *Create
uptime check*:
1. Protocol **HTTPS**, resource type **URL**, hostname `mediease.duckdns.org`, path `/ready`,
   check frequency **5 minutes**.
2. Regions: keep the default set (Google needs at least three).
3. Response validation: content **contains** `"database":"ok"`; acceptable codes **2xx**.
4. Alert and notification: create an alert policy with an **email** notification channel to your
   address; it fires when the check fails.
5. Name it `MediEase /ready` and create it. The check's page shows each region's result.

**Test both** (in clinic hours): `docker compose stop api` → within about 10 minutes a
"[MediEase alert] 1 new" email (`[critical] api is not running`) and Google's incident email;
`docker compose start api` → "1 resolved" and Google's recovery email.

**What each alert means and the first step:**

| Alert | Sent | First step |
|---|---|---|
| `[critical] api / web / db / caddy is not running` or `unhealthy` | any hour | `make ps`, then `docker compose logs --tail 100 <service>`; `make up` restarts what stopped. A failed migration: §4 |
| `[critical] docker compose does not answer` | any hour | `sudo systemctl status docker`; `sudo systemctl restart docker`, then `make up` |
| `[warning] worker / upload-worker / clamav is not running` | 08:00–22:00 IST | As above. Reminders and scans wait in the queue; nothing is lost |
| `[warning] N server errors in the API in the last 5 minutes` | 08:00–22:00 | `docker compose logs --since 15m api \| grep -E 'server_error\|unexpected_error'`; each line has a `request_id` (DEBUGGING.md) |
| `[warning] N failed sign-ins and M accounts locked in the last 5 minutes` | 08:00–22:00 | Possible password guessing: §17 step 3, then §15 if it continues. The per-address limit (30 a minute) already slows one source |
| `[warning] N webhook calls with a wrong signature or token` | 08:00–22:00 | Someone is probing `/webhooks/whatsapp`; nothing is accepted without the signature. If it is Meta itself, `WHATSAPP_APP_SECRET` changed: §13 |
| `[warning] N dead jobs in the last 24 hours` | 08:00–22:00 | §6. Clears 24 hours after the last one died |
| `[warning] N running jobs stuck` / `the oldest due job has waited M minutes` | 08:00–22:00 | `make ps` (is the worker up?), then §6 |
| `[warning] the last backup failed` / `no backup has finished in 26 hours` | 08:00–22:00 | `journalctl -u mediease-backup.service -n 30`; run it again: `sudo systemctl start mediease-backup.service` (§39) |
| `[warning] the disk is N% full` | 08:00–22:00 | `df -h`, `docker system df`; `docker image prune -a` removes old images (never `docker volume prune`) |
| `[warning] the certificate ends in N days` | 08:00–22:00 | Caddy renews by itself 30 days ahead: `docker compose logs caddy \| grep -i certificate`; port 80 must stay open |

A problem that lasts is repeated once a day ("still failing"). Warnings that start after 22:00
are held and sent at 08:00 IST. If the email itself fails, the watch tries again on the next run.
Thresholds can be changed with `WATCH_5XX_THRESHOLD`, `WATCH_SIGNIN_FAILURES`,
`WATCH_WEBHOOK_FAILURES`, `WATCH_QUEUE_AGE_SECONDS`,
`WATCH_DISK_PERCENT` and `WATCH_CERT_DAYS` lines in `.env` (the script reads only those).
Alert emails carry service names, counts and codes only, never patient data (NFR-07).

### 42. Log review for personal data (M9-P3)

**When:** monthly, after a release that adds logging, and during an incident (§15).
In `/opt/mediease` on the VM: `bash scripts/log-review.sh` (the last 7 days; `SINCE=24h` for a
day). It looks in every service's log for values shaped like an Indian mobile number, an email
address or an Aadhaar number, skips masked ones (`+91******3210`, `a***@example.com`), and prints
only counts and the event names that carried them, never the values, so its output can be pasted
into a ticket.

- "nothing … in the last 168h": record the date in the M9 design (§12) and stop.
- A finding in `api`, `worker` or `upload-worker` names the event: find the `logger` call for it,
  mask the value (`PhoneNumber.masked()`, `EmailAddress.masked()`) or drop it, add a log-capture
  test, and release. The old lines rotate out within days (5 × 10 MB per service).
- A finding in `caddy`, `db`, `clamav` or `mailpit` is a third-party image: check what it logs
  (for example a URL with a query string) before changing anything. `db` was found logging
  constraint errors with the row's values and now runs with `log_error_verbosity=terse` and
  `log_min_error_statement=panic` (M9-P3). On a VM deployed before that, the old lines stay until
  Docker rotates them; to clear them at once: `docker compose up -d --force-recreate db`
  (a new container starts with an empty log; the data volume is kept).

### 43. Patient data requests: export and erasure (M9-P3, spec patient-data-requests)

**Only on the clinic owner's written request** (an email from the owner's address, naming the
patient's code). The clinic answers the patient; MediEase does what the clinic asks (§12). Keep
the request email; note its date and the completion date in the M9 design.

**Export (the patient asks for their data).** On the VM, in `/opt/mediease`:
```bash
make patient-data ARGS="export <clinic-slug> <patient-code>"
```
It writes `.exports/<slug>-<code>-<date>.zip` (owner-only), an AES-256 zip with `record.json`
(every row about the patient, by table), the issued prescriptions as printed and the visit
reports, and prints a password **once**. Copy the file off the VM (the Console's SSH window →
*Download file*), send it to the owner, and tell them the password **by phone**, never in the
same email. Then delete it on the VM: `rm .exports/<file>.zip`. It opens with 7-Zip or WinRAR
(not Windows Explorer). Audited as `patient.data_exported`.

**Erasure (the patient asks to be forgotten).**
1. If the command says the patient has upcoming appointments or open booking requests, ask the
   clinic to cancel or answer them first.
2. `make patient-data ARGS="erase <clinic-slug> <patient-code>"`: it lists what it changes and
   asks you to type the code again.
3. What goes: the name (becomes "Erased patient"), phone, exact date of birth (the age at
   registration stays), guardian, consents (messages stop); their app links, invitations,
   reminder choices and dose marks; open patient links; scheduled reminders; the phone on
   messages and on booking requests (with the age, sex and reason given there); the name in staff
   notifications; the stored prescription and receipt PDFs (drawn again, anonymised, if the clinic
   downloads them).
4. What the clinic keeps, under the code, for its legal record-keeping (*Counsel*, L-04): visits
   and addenda, prescriptions, bills and payments, reports attached to visits, the audit log. A
   patient app account is the person's own and is not deleted; if they want it gone too, it is a
   separate request (FR-PRT-10).
5. Backups keep the old rows for up to 30 days, then they are gone (§39). Audited as
   `patient.erased`, with counts only. It cannot be undone, and a second run is refused.

### 44. Onboarding rehearsal: a test clinic end to end in under 60 minutes (M9-P5)

**Why:** goal G4 (PRD) and the M9 exit criteria. The clock is the clinic's onboarding checklist,
which the app writes once per step and never overwrites; `make onboarding-report SLUG=<slug>`
reads it. Rehearse on the production VM, as a real pilot would run, with **invented** data only.

**Before the clock (not timed, about 10 minutes):**
- A name and slug that are plainly a test: *Rehearsal Clinic*, `rehearsal-clinic-<yyyymmdd>`.
- Two invented doctors (`Dr. Test One`, qualification `MBBS`, registration `TEST-0001`, council
  `Test Medical Council`), invented phones (`+919000000xxx`).
- Addresses you can read, using Gmail's plus addresses: `you+rh-owner@gmail.com`,
  `you+rh-doctor@gmail.com`, `you+rh-desk@gmail.com` all arrive in your inbox.
- Four windows: the ops user (normal), owner, doctor and desk (incognito or separate Chrome
  profiles). A note open to write down anything that slowed you.

**Timed (the clock starts when the ops wizard opens):**
1. Ops: **Clinics → Create clinic**: the clinic, both doctors, the owner's invitation. Copy the
   link (shown once).
2. Owner: open the link, set a password, sign in.
3. Owner: **Team** → invite the second doctor and the front desk by email; each accepts from the
   email in their own window.
4. Owner: **Settings → Schedule**: each doctor's weekly hours. **Settings → Fees**: the
   consultation fee.
5. Patients: ops **Clinics → Import patients** on the clinic's row, with an invented CSV
   (`scripts/fixtures/patients-import-sample.csv` is one): *Check file*, read the report, then
   *Import N patients*. Or the desk registers three invented patients by hand.
6. Desk: book one of them today; **Queue** → *Arrived*.
7. Doctor: open the patient, write and **issue** a prescription. The clock stops here
   (`first_prescription_at`).

**After:**
1. `make onboarding-report SLUG=rehearsal-clinic-<yyyymmdd>`: minutes per step and `total N
   minutes; target under 60 (G4) MET` or `NOT MET`.
2. Write the result and every slowdown in the M9 design (§13); turn each real slowdown into an
   issue.
3. Take the test clinic out of sight: ops **Clinics → Suspend…** on its row, reason *Other* with
   the note "onboarding rehearsal". It disappears from search, its page and booking; its rows
   stay (clinics are not deleted).

### 45. Monthly invoices to clinics: check, issue, mark paid (M8-P5, P6)

MediEase's own invoice to each clinic: its plan's price and its messaging usage with the markup.
Design: `docs/milestones/M8-multi-clinic-whatsapp.md` §P5, §P6. Prices include GST and no tax line
is shown while MediEase has no GSTIN (Q5). Your own steps are in `docs/DEVELOPER_ACTIONS.md` §M8.

**What happens by itself.** In the first hour of each month (the clinic's zone), the worker drafts
every active clinic's invoice for the month that just ended (`schedule_invoice_drafts`, then one
`draft_invoice` job per clinic). A month inside a clinic's trial has nothing to charge and gets no
draft. Nothing is sent to anyone until ops issue it.

**Each month, after the 1st:**
1. Ops console → **Billing → Invoices**, the month at the top. Every clinic with something to
   charge has a **Draft**.
2. Open each draft. Read its lines and total. A warning ("not priced yet" or "missing from the
   ledger") means stop: unpriced messages may still be priced by a late delivery report, and a
   message missing from the ledger is a fault (log `invoice.unrecorded_messages`). Ask the agent
   before issuing that one.
3. **Preview PDF** shows it as the clinic will see it, marked "Draft — not issued".
4. **Issue…** → *Issue the invoice*. It gets the next number of the financial year
   (`ME/2026-27/0001`) and can no longer change. The clinic's owners get a notice in the app and an
   email with the number, the month and the total.
5. When the clinic's UPI payment arrives: open the invoice → **Mark paid…** → the UPI reference →
   *Mark paid*. The owner sees "Paid on …, UPI ref …"; the audit log records the payment without
   the reference.

**A clinic not yet paying** (still choosing a plan after its trial): **Void…** its draft. Nobody is
told. If it should be billed after all, open the void one and **Draft again**: the month is
drafted afresh from the clinic's plan and ledger.

**An earlier month** (one before invoicing started, or one the job missed): **Draft a month** at
the top of *Billing → Invoices* → the clinic → one of the last 12 months that have ended → *Draft
the invoice*. The screen moves to that month with the new draft open; check and issue it as above.
Two limits: the clinic's *current* plan is charged for the whole month (plan changes are not
kept), and only messages recorded in the usage ledger are charged (none before M8-P5). "Nothing was
drafted" means the month already has an open invoice (void it first) or nothing to charge (a month
in the trial). The current month is refused (422 `SUB_MONTH_NOT_ENDED`) until it ends in the
clinic's zone.

**Checks:**
- `make config-check` lists `INVOICE_SELLER_NAME`, `…_ADDRESS`, `…_EMAIL` and `INVOICE_UPI_ID`.
  An unset UPI ID leaves "How to pay" off the owner's page and "Pay by UPI" off the PDF.
- An issued invoice cannot be changed or voided (409 `SUB_INVOICE_NOT_DRAFT`); it is corrected
  with a credit note (below).
- The PDF of an issued, then a paid, then a cancelled invoice, and a credit note, are each
  rendered once and kept (`invoice/<clinic>/<id>/` in blob storage); deleting those files only
  makes the next download render them again.

**A wrong issued or paid invoice: cancel it with a credit note.** A credit note cancels the whole
invoice; there are no partial credit notes.
1. Open the invoice → **Cancel with credit note…** → the reason (up to 200 characters; the owner
   reads it on the credit note) → *Issue the credit note*. It gets the next number of the
   financial year in its own series (`ME/CN/2026-27/0001`) and cannot be undone. The invoice
   becomes *Cancelled* and keeps its number and lines.
2. The owners get a notice in the app and an email with the reason. Their *Invoices* page shows
   the cancelled invoice with **Download credit note**.
3. **If it was paid:** the payment stays recorded on the invoice. Settle the money with the clinic
   outside MediEase: refund it by UPI, or agree that it pays the corrected invoice, and record
   the corrected invoice as paid with the same UPI reference.
4. Fix the cause (for example the clinic's plan), then **Draft again** on the cancelled invoice
   (or *Draft a month*). Check and issue the new draft as usual; it gets a new invoice number.
The audit log records `invoice.credited` with both numbers, never the reason.
Once MediEase registers for GST, credit notes have legal time limits: ask your accountant.

### 46. A clinic's own WhatsApp number (M8-P1)

A clinic with its own Meta WhatsApp Business account can send its patients' messages from its own
number. Ops enter it; every other clinic keeps sending from MediEase's number (the `WHATSAPP_*`
settings, which production keeps `disabled`). Design: `docs/milestones/M8-multi-clinic-whatsapp.md`
§P1.

**Before you start.** `WHATSAPP_TOKEN_KEYS` must be set (the API does not start in production
without it; `infra/gcp/new-env.sh` writes one for a new VM). Generate a key with
`python3 -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"`.
Rotating works as for `MESSAGING_PHONE_KEYS`: put the new key first, keep the old one after it.

**Ask the clinic for** (from Meta's WhatsApp Manager and its Meta app):
- the **phone number ID** and the **WhatsApp Business account ID**;
- a **system user access token** with the WhatsApp permissions (one that does not expire);
- the **app secret** of its Meta app;
- confirmation that MediEase's **templates** (`apps/api/src/mediease_api/adapters/messaging/
  templates.yaml`, the provider names) are approved in its account under the same names.

**Connect.** Ops console → **Clinics** → the clinic → *WhatsApp number* → **Connect…** → the four
values → tick the templates box → *Check and connect*. MediEase asks Meta about the number with
the token first; a refusal ("the access token was refused", "this token cannot see that phone
number ID") saves nothing. Once connected the section shows the number, its verified name and
quality. The token and the app secret are never shown again, and the audit log
(`whatsapp.connected`) records the phone number ID only.

**Delivery reports.** In the clinic's Meta app, set the webhook to `<public API URL>/webhooks/whatsapp`
with MediEase's `WHATSAPP_VERIFY_TOKEN` (set it in `.env` if it is empty) and subscribe to
`messages`. Reports signed with the clinic's app secret are accepted for its own number only. A
STOP reply still opts the patient out at every clinic until per-clinic STOP (M8-P4).

**Billing.** Meta charges the clinic directly for messages from its own number, so they are not on
MediEase's invoice and are not counted in its checks; their cost still shows in *Messaging costs*.

**"Error" on the number.** Meta refused the token (expired or permissions removed). The clinic's
WhatsApp messages fail with `MSG_CONNECTION_ERROR`, and the front desk sees them as not sent; they
are never sent from MediEase's number instead. Get a new token from the clinic, then **Replace…**
with the same number.

**Disconnect…** stops using the number: the clinic's messages go out from MediEase's number again
and its delivery reports are refused. The row stays as history; the number can be connected again.

### 47. Clinic details and doctors: the owner's Clinic tab (issue #131)

Owners change these themselves under **Clinic & Team → Clinic** (`/settings/clinic`):
- **Details:** name, phone (with the country code), address, city, state, pincode and
  specialties (separated by commas). Only what changed is saved and audited (`clinic.updated`
  names the fields). The slug never changes.
- **Timezone:** shown, not editable by owners (422 `CLN_TIMEZONE_FIXED`), because it moves every
  schedule and reminder. MediEase changes it (issue #133): ops console → **Clinics** → the clinic
  → *Timezone* → **Change…** → the zone (Asia/Kolkata is first) → *Change the timezone*.
  - Refused while the clinic has bookings today or later (409 `CLN_CLINIC_HAS_BOOKINGS`, with
    the count): wait until they are over, or have the clinic move or cancel them.
  - The clinic's future sessions move to the new zone's times, with the same hours on the clock.
    Reminders already queued and the current month's invoice keep the times they were set with.
  - The owner sees "MediEase changed the clinic's timezone" in their audit log
    (`clinic.timezone_changed`, from and to); nobody is notified otherwise.
- **Doctors:** *Add a doctor* with the name as printed, qualification, registration number and
  council (specialty optional); a new doctor waits for MediEase's check before showing in the
  directory. *Edit* corrects the details; a new registration number or council clears the
  verification (spec R47), so check it again in the ops console (*verify doctor*).
- **Deactivate…** a doctor who has left. Refused while they have bookings today or later
  (409 `CLN_DOCTOR_HAS_BOOKINGS`, with the count): add leave for the doctor in *Schedule*, move or
  cancel the bookings in *Bookings to move*, then deactivate. *Reactivate* brings them back if the
  plan has room. Visits and prescriptions keep the doctor either way.
