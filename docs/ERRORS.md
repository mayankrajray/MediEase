# MediEase — Error Catalogue

Every error the API returns has a stable `code`. Codes never change meaning; retired codes are
marked, not reused. Add a row in the same change that introduces a code.

**Columns:** *Code* · *HTTP* · *Meaning* (what the user was told) · *Likely cause* · *Where to look*.
Status: codes marked *(planned)* are designed but not yet implemented; the milestone is in brackets.

## Prefixes

| Prefix | Area | | Prefix | Area |
|---|---|---|---|---|
| `CFG_` | Configuration (start-up only) | | `APT_` | Appointments and schedules |
| `READY_` | Readiness | | `QUE_` | Queue transitions |
| `REQ_` | Generic request problems | | `VIS_` | Visits |
| `AUTH_` | Authentication and session | | `RX_` | Prescriptions |
| `PERM_` | Authorisation | | `LINK_` | Patient links |
| `CLN_` | Clinic administration | | `REM_` | Reminders |
| `PAT_` | Patients | | `MSG_` / `WH_` / `JOB_` | Messaging, webhooks, jobs |
| `PRT_` | Patient portal accounts (M6a-P3) | | `AUD_` | Audit log (M6a-P8) |
| `SYS_` | Unexpected server errors | | `WEB_` | Web app → API (raised in the browser/web server, never by the API) |
| `SUB_` | Plans and limits (M6d-P7) | | `AI_` | The assistant (M7a) |
| `UPL_` | Prescription uploads (M7b) | | `PSH_` | Web push (M7e) |

## Platform

| Code | HTTP | Meaning | Likely cause | Where to look |
|---|---|---|---|---|
| `CFG_INVALID` | — (process exits) | Settings failed validation | Missing/invalid env var | Start-up log `config.invalid` naming the field(s), `.env.example` (M0-P2) |
| `READY_DB_UNAVAILABLE` | 503 | Database not reachable | db down, wrong host (`db` inside compose, `localhost` outside), wrong credentials | `ready.check_failed` (WARNING) with `cause`; `make ps`, db logs, DEBUGGING §5.2 (M0-P3) |
| `READY_DB_TIMEOUT` | 503 | Database check exceeded 2 s | Connect, pool wait or `SELECT 1` took over 2 s: db overloaded, network, pool exhausted | `ready.check_failed` with `cause` (`ConnectionTimeout`, `QueryCanceled`, `TimeoutError`); db metrics, slow queries (M0-P3) |
| `REQ_VALIDATION_FAILED` | 422 | Request body/query invalid | Client sent wrong shape (Pydantic, M1-P2), or a value failed a domain rule (`InvalidValue`) | `details.fields[]` lists each `field` and `reason`; the value itself is never echoed (M1-P2). M6b-P3 fields: `items.N.frequency` (not a 0/1 pattern of 3 or 4 slots with a 1: write it as CUSTOM), `items.N.duration_days` (DAYS needs days, other kinds none), `starts_on` (more than 30 days from today), `date` (plan more than 30 days away), `slot_times` (out of order or outside 05:00–23:30), `item_id` / `slot` / `remind_at` (a reminder for an untimed line, a slot the line lacks, or a time outside 05:00–23:30) |
| `REQ_NOT_FOUND` | 404 | Resource not found | Unknown route (M0-P2); wrong ID **or other clinic's resource** (M1+; repositories raise `NotFound` from M1-P1) | Access log `route` is null for unknown routes; tenancy context for resources — expected for cross-clinic access |
| `REQ_METHOD_NOT_ALLOWED` | 405 | Method not allowed on this URL | Client used the wrong HTTP method | `Allow` response header lists valid methods (M0-P2) |
| `REQ_UNSUPPORTED_MEDIA_TYPE` | 415 | Wrong body format | JSON endpoint called without `Content-Type: application/json` (e.g. an HTML form); the patient import called without `text/csv` (M2-P4) | Client request headers (M1-P2) |
| `REQ_REQUEST_ENTITY_TOO_LARGE` | 413 | The body is too large | The patient import's file is over 2 MB (M2-P4; the limit applies to that route only) | Split the file; RUNBOOK §10 |
| `REQ_CONFLICT_IDEMPOTENCY` | 409 | Same `Idempotency-Key` with a different body | Client retry bug | Client code *(planned, M1)* |
| `REQ_RATE_LIMITED` | 429 | Too many requests | Abuse or client loop | `Retry-After` header; rate-limit logs *(planned, M1)* |
| `SYS_UNEXPECTED` | 500 | Something went wrong | Unhandled exception | API log `level=ERROR` (`app.unexpected_error`) with same `request_id`, stack trace (M0-P2) |

Other framework-level 4xx errors without a catalogued code are returned in the envelope as
`REQ_<WERKZEUG_NAME>` (e.g. `REQ_UNSUPPORTED_MEDIA_TYPE`); give them a row here when a feature
starts relying on them. Any 5xx is returned as `SYS_UNEXPECTED` (M0-P2).

## Web app → API (M0-P4)

Raised by `apps/web/src/lib/api/client.ts`, never by the API. Shown to staff with
"Ref: <request_id>"; the ID is the one the web app sent, so search the API log for it — if it is
absent there, the request never reached the API.

| Code | HTTP | Meaning | Likely cause | Where to look |
|---|---|---|---|---|
| `WEB_API_UNREACHABLE` | — (status 0) | The API could not be reached | API down or starting, wrong `API_INTERNAL_URL`, DNS, or no answer within 5 s (`details.reason`: `network` or `timeout`) | `make ps`, `docker compose logs api`, `API_INTERNAL_URL` in the web environment |
| `WEB_API_BAD_RESPONSE` | as received | The response was not the contract's JSON | A proxy's HTML error page (502/504), an empty body, or contract drift | Response body in the web server log; `make contract-check`; API contract tests |

## Auth and permissions (M1)

| Code | HTTP | Meaning | Likely cause | Where to look |
|---|---|---|---|---|
| `WEB_CLINIC_NOT_ONBOARDING` | 409 (web) | <clinic> is already set up, so it cannot be continued here | The ops wizard was opened with `?clinic=<id>` for a clinic that is no longer `ONBOARDING` | Clinic status in `/ops`; raised by the web app, never by the API |
| `AUTH_INVALID_CREDENTIALS` | 401 | Wrong login details | Typo, unknown email/phone, or no password set yet; never reveals which. Also a wrong current password when accepting an invitation for an existing account (R13; the audit row carries `via: invite`) | `auth.sign_in_failed` with `reason` (`unknown_identifier`, `no_password`, `wrong_password`) and `user_id` when known (M1-P2) |
| `AUTH_LOCKED` | 423 | Account temporarily locked | 5 consecutive wrong passwords (FR-AUTH-04), counted across sign-in and invitation acceptance for an existing account (R13); `Retry-After` and `details.retry_after_seconds` give the remaining time | `auth.locked` (WARNING); `users.locked_until`. Waiting 15 min unlocks; ops can clear `locked_until` (RUNBOOK §17) (M1-P2) |
| `AUTH_SESSION_EXPIRED` | 401 | Please sign in again | Refresh token missing, unknown, expired or revoked (signed out); from M1-P3 also a missing, invalid or expired `me_access` token, or a session whose refresh-token family is no longer live (sign-out and reuse revocation end access at once) | `auth.refresh_failed` / `auth.rejected` with `reason`; cookie jar; `refresh_tokens` row (M1-P2, M1-P3) |
| `AUTH_REFRESH_REUSED` | 401 | Session ended for safety | A rotated refresh token was presented again → whole family revoked. Possible token theft, or two refreshes racing (the web app serialises them with a Web Lock since M1-P6) | `auth.refresh_reused` (WARNING) with `user_id`, `session_id` (= `refresh_tokens.family_id`) (M1-P2) |
| `AUTH_CSRF_INVALID` | 403 | Request could not be verified | Unsafe `/api/*` request with session cookies but missing/mismatched `X-CSRF-Token` (must equal the `me_csrf` cookie) | Web client; DEBUGGING §5.3 (M1-P2) |
| `AUTH_ACCOUNT_DISABLED` | 403 | Account disabled | Right password, but user disabled or no `ACTIVE` membership (and not ops); on refresh it also revokes the session; from M1-P3 also returned mid-session when the user or their last membership is deactivated (R7, AC4) | `auth.sign_in_failed` / `auth.refresh_failed` / `auth.rejected` with `reason`; `users.status`, `clinic_memberships.status` (M1-P2, M1-P3) |
| `PERM_DENIED` | 403 | You don't have access to this action | The role lacks the permission the endpoint declared (`details.permission`, `details.role`), an ops user called a clinic route, or clinic staff called an ops route (R10) | `perm.denied` with `reason`; PRD §8.1 matrix in `domain/identity/permissions.py` and its table test (M1-P3) |
| `PERM_CLINIC_REQUIRED` | 400 | Choose a clinic | A user with several memberships sent no `X-Clinic-ID`, or sent one that is malformed or not one of their clinics — the same answer either way, so it never reveals that a clinic exists (R6) | `perm.denied` `reason=clinic_required` with `clinic_count`; clinic switcher (M1-P3) |
| `CLN_SUSPENDED` | 403 | This clinic is suspended | The resolved clinic is `SUSPENDED`; `/me` still lists it with its status so the web app can explain why | `perm.denied` `reason=clinic_suspended`; `clinics.status`; ops reactivates (M1-P3) |
| `CLN_SLUG_TAKEN` | 409 | That clinic URL is taken | Another clinic already uses that slug; slugs are unique platform-wide because they appear in public links from M7 | Ops "create clinic" form; `clinics.slug` (M1-P5) |
| `CLN_MEMBER_EXISTS` | 409 | This person is already a member of this clinic | I2: one membership per user per clinic. Refused for an active member. A still-pending invitation is re-issued instead, and from M6a-P5 a deactivated member is invited back (`staff.reinvited`) | `clinic_memberships` for that clinic and user (M1-P5) |
| `CLN_INVITE_RATE_LIMITED` | 429 | Too many invitations for now | M6a-P5: more than 10 invitations in an hour for one clinic (`POST /clinic/staff`), or more than 3 resends in an hour for one member (`POST /clinic/staff/{id}/resend`). `Retry-After` gives the seconds to the next hour | `staff.invite_rate_limited` with `bucket`; `public_rate_limits` rows `staff-invite:<clinic>` / `staff-invite-resend:<membership>` |
| `CLN_DOCTOR_HAS_BOOKINGS` | 409 | This doctor has upcoming bookings; move or cancel them first | Issue #131 (Q-C3): an owner deactivated a doctor with booked, arrived or in-consultation appointments today or later. `details.count` says how many | Add leave for the doctor in Schedule, then move or cancel the bookings in *Bookings to move* |
| `CLN_CLINIC_HAS_BOOKINGS` | 409 | This clinic has upcoming bookings, so its timezone stays | Issue #133 (Q-T1): ops changed the timezone of a clinic with booked, arrived or in-consultation appointments today or later. `details.count` says how many | Wait until they are over, or move or cancel them, then change it |
| `CLN_TIMEZONE_FIXED` | 422 | The clinic's timezone is changed by MediEase | Issue #131 (Q-C4): an owner sent a different `timezone` to `PATCH /clinic`; it moves every schedule and reminder | MediEase changes it in the ops console (*Clinics* → the clinic → *Timezone* → *Change…*; RUNBOOK §47) |
| `CLN_NO_DOCTOR_PROFILE` | 409 | You have no doctor profile in this clinic | M6a-P6: a doctor's view asked for by someone with no active doctor profile here: `GET /dashboard/today?view=doctor` (also front desk) or `GET /my-patients`. The owner links one on the Team page (*Link doctor profile*) | `/me` `doctor_id` is null; `doctors.user_id` for that clinic |
| `CLN_INVITE_INVALID` | 404 | This invitation link is not valid | Unknown or malformed secret, or one retired by a newer invitation to the same person | `staff.invite_rejected` with `reason`; `clinic_memberships.invite_token_hash` (M1-P5) |
| `CLN_INVITE_EXPIRED` | 410 | This invitation has expired | Older than 7 days (`INVITE_TTL`); the clinic invites them again | `staff.invite_rejected` `reason=expired`; `invite_expires_at` (M1-P5) |
| `CLN_INVITE_USED` | 410 | This invitation has already been used | The membership is active already: sign in instead. The digest is kept precisely so a replay can say this | `staff.invite_rejected` `reason=used`; `invite_accepted_at` (M1-P5) |
| `CLN_LAST_OWNER` | 409 | A clinic needs at least one owner | Demoting or deactivating the only active owner (R9). Raised by `ClinicMembership.change_role`/`deactivate`; reached over HTTP by `PATCH /api/v1/clinic/staff/{membership_id}` (M1-P4), which records nothing when it refuses | Staff settings; `clinic_memberships` roles and statuses for that clinic |
| `CLN_OWNER_REQUIRED` | 409 | A clinic needs an active owner before it can be activated | Activating a clinic whose owner has not accepted the invite yet (I1) | Ops onboarding; `Clinic.activate` (domain, M1-P1) |
| `CLN_INVALID_TRANSITION` | 409 | That status change isn't allowed | e.g. deactivating a deactivated membership, suspending an onboarding clinic, or (M6a-P5) resending the invitation of a member who is not `INVITED`, or (M6a-P7) choosing a notification channel other than `IN_APP` (`entity`: `notification preference`); `details`: `entity`, `state`, `action` | State machines in `domain/clinics`, `domain/identity` (domain, M1-P1) |

Domain codes marked *(domain, M1-P1)* are raised by the domain today; they reach HTTP clients
through the error envelope once endpoints use them (M1-P3/P5). Every domain or application codehas its HTTP status in `delivery/errors.py::DOMAIN_ERROR_STATUS`; a code missing there is logged
as `app.unmapped_domain_error` and answered as `SYS_UNEXPECTED`. Input that fails a domain value
rule (phone, email, slug, PIN code, time zone, required text) raises `REQ_VALIDATION_FAILED` with
`details.fields` — never the rejected value. A repository given another
clinic's entity raises `TenancyViolation`, a programming error that surfaces as `SYS_UNEXPECTED`
(see "Platform"), not as a user-facing code.

**Database-level guard (not an API code).** `UPDATE`, `DELETE` and `TRUNCATE` on `audit_events`
fail with `AUD_APPEND_ONLY` (FR-AUD-02, M1-P4). No request can reach it — nothing in the
application issues those statements — so it never appears in an error envelope; it protects
against a bug, a migration mistake or a stolen connection. Lifting it is an approved procedure
(RUNBOOK §18).

## Patient portal and Google sign-in (M6a-P3)

ADR-0015. Portal routes use the portal cookies (`me_pt_access`, `me_pt_refresh`, `me_pt_csrf`)
and audience `mediease-portal`; the staff codes above (`AUTH_SESSION_EXPIRED`,
`AUTH_REFRESH_REUSED`, `AUTH_CSRF_INVALID`, `AUTH_LOCKED`, `AUTH_ACCOUNT_DISABLED`) mean the same
for a portal session, logged as `portal.*` instead of `auth.*`. A staff token on a portal route,
or a portal token on a staff route, is `AUTH_SESSION_EXPIRED` (`auth.rejected` / `portal.rejected`
`reason=invalid_token`).

| Code | HTTP | Meaning | Likely cause | Where to look |
|---|---|---|---|---|
| `PRT_INVALID_CREDENTIALS` | 401 | The email or password is incorrect | Unknown email, a Google-only account (no password), or a wrong password; never says which | `portal.sign_in_failed` with `reason` (`unknown_email`, `wrong_password`, `locked`) and `account_id` when known |
| `PRT_EMAIL_TAKEN` | 409 | An account with this email already exists | Sign-up with an email a password account already uses (one per email, `uq_patient_accounts_password_email`). Accepted enumeration risk, rate limited (decision 7). A Google account with the same email is separate and never merged | `portal.sign_up_refused` `reason=email_taken` |
| `AUTH_RATE_LIMITED` | 429 | Too many attempts; wait a minute | Over 10 portal sign-ups, 30 portal sign-ins or 30 Google starts/callbacks per minute from one caller (salted IP fingerprint); from M6a-P4 also 5 reset requests or 10 reset/verify completions per minute, and more than 3 verification resends an hour for one account. `Retry-After` gives the seconds | `auth.rate_limited` with `bucket` (`portal-sign-up`, `portal-sign-in`, `google`, `password-reset-staff`, `password-reset-patient`, `password-reset-complete`, `verify-email`); `public_rate_limits` |
| `AUTH_GOOGLE_FAILED` | redirect | Google sign-in did not finish | The callback answers with a redirect to `/sign-in` (staff) or `/sign-in?role=patient` (M10-P3) and `reason=` instead of an envelope: `google_failed` (flow cookie missing, expired or tampered with, `state` mismatch, ID token refused, email not verified, fake provider without a login hint), `google_cancelled` (Google returned `error`, e.g. `access_denied`), `account_disabled`, `too_many_attempts` | `google.failed` with `intent` and `reason` (`flow_invalid`, `state_mismatch`, `provider_error`, `id_token_invalid`, `nonce_mismatch`, `token_refused`, `jwks_unreachable`, `email_not_verified`, `fake_login_hint_missing`, …) |
| `AUTH_GOOGLE_NO_STAFF_ACCOUNT` | redirect | No MediEase staff account uses this Google address | Staff Google sign-in whose verified email matches no staff user, or a platform ops user (who may not use Google). Google never creates staff access (FR-AUTH-07); redirect reason `google_no_account` | `google.failed` `intent=staff` `reason=unknown_email` or `platform_ops`; invite the address first |

## Patient portal linking (M6b-P1)

Patient portal spec R2-R9. Logged as `portal.*` with IDs only (never a digit, name or email).

| Code | HTTP | Meaning | Likely cause | Where to look |
|---|---|---|---|---|
| `PRT_INVITE_INVALID` | 404 | This invitation is no longer valid | One answer for an unknown, used, superseded (staff invited again) or expired (7 days) invite, or a suspended clinic's | `portal.invite_invalid` with `invite_id` when known; `patient_portal_invites` (`used_at`, `superseded_at`, `expires_at`) |
| `PRT_ALREADY_LINKED` | 409 | These records can't be linked to this account | The record already has an active link to an account (also when staff invite it), or this account already has a record in that clinic (one per clinic until dependents, FR-PRT-09). An invite stays usable | `portal.link_refused` `reason=PRT_ALREADY_LINKED`; `patient_account_links WHERE revoked_at IS NULL` |
| `PRT_UNVERIFIED_ACCOUNT` | 403 | Verify your email address first | Linking by a prescription link from a password account whose email is not verified; checked before the last-4 check, so nothing is counted | `portal.link_refused` `reason=PRT_UNVERIFIED_ACCOUNT`; the patient resends the verification email (RUNBOOK §20) |
| `BKG_ALREADY_ANSWERED` | 409 | This request has already been answered or has expired | A second answer to the same request (two staff at once, a retry, the patient after staff) or an answer after the deadline; the first answer stands (M6b-P5, R31a) | `booking_requests.status`, `answered_by`, `decided_at`; `booking_request.*` audit rows |
| `PRT_REQUEST_EXISTS` | 409 | You have already asked for this session | The account has a `PENDING` request for the session (unique partial index, M6b-P4) | `booking_requests WHERE account_id = ... AND status = 'PENDING'` |
| `PRT_TOO_MANY_REQUESTS` | 409 | You have 5 open requests | Five `PENDING` requests across clinics for the account (FR-BKG-07) | The same table, by account |
| `PRT_RATE_LIMITED` | 429 | Too many attempts | More than 5 requests an hour per account, 20 an hour per address, or 5 a day per phone number; `Retry-After`. Reads: 60 a minute per address (M6b-P4, R15) | Logs `booking.rate_limited` with the bucket kind only; RUNBOOK 24 |
| `PRT_DOSE_NOT_MARKABLE` | 409 | This dose can only be marked from the start of its day until 48 hours after its time | Marking, changing or clearing a dose of a future day, or more than 48 hours after its scheduled time (the account's slot time on its day, clinic clock) (M6b-P3b, R46) | `dose.marked` / `dose.cleared` are not written; the account's slot times under *Account* |

The prescription route's wrong or locked answers are the patient link codes (`LINK_CHALLENGE_FAILED`,
`LINK_LOCKED`, `LINK_INVALID`, `LINK_EXPIRED`, `LINK_REVOKED`, `LINK_RATE_LIMITED`, "Patient links"
below) and count towards the same link's lock. An ID outside the account's links is
`REQ_NOT_FOUND` (`portal.not_found`).

## Emailed links and account email (M6a-P4)

ADR-0016. A reset request always answers 202 `{"accepted": true}`; whether an email went out is
only in the log (`auth.password_reset_requested` `sent=true|false`).

| Code | HTTP | Meaning | Likely cause | Where to look |
|---|---|---|---|---|
| `AUTH_TOKEN_INVALID` | 404 | This link is not valid any more | Unknown, already used, superseded by a newer link to the same account, for another kind of account (a staff link on the portal), or sent to an address the account no longer has; one answer for all | `auth.email_token_rejected`; `email_tokens` `used_at` / `superseded_at` for the account (never search by the token) |
| `AUTH_TOKEN_EXPIRED` | 410 | This link has expired | A reset link after 30 minutes, a verification link after 24 hours | `email_tokens.expires_at`; ask for a new link |
| `EMAIL_SMTP_UNREACHABLE` | job | The worker could not reach the SMTP server | Provider down, wrong `SMTP_HOST`/`SMTP_PORT`, or locally the `mailpit` container stopped; retried with back-off, each retry with a new link | `email.failed` (WARNING) with `reason`, `attempt`; `jobs.last_error_code` for kind `send_auth_email` or (M6a-P5) `send_staff_invite`; RUNBOOK §20 |
| `EMAIL_SMTP_AUTH_REFUSED` | job (dead) | The SMTP login was refused | Wrong `SMTP_USERNAME`/`SMTP_PASSWORD`; not retried | `email.failed`; the provider's SMTP key page |
| `EMAIL_SMTP_RECIPIENT_REFUSED` | job (dead) | The provider refused the address | An address the provider has suppressed (earlier bounce or complaint); not retried | The provider's suppression list |
| `EMAIL_SMTP_<code>` | job | Another SMTP answer | 4xx is retried (e.g. `EMAIL_SMTP_451`), 5xx is not (e.g. sending domain not verified) | `email.failed`; the provider's logs (L-11) |

## Patients (M2)

| Code | HTTP | Meaning | Likely cause | Where to look |
|---|---|---|---|---|
| `PAT_PHONE_INVALID` | 422 | Phone number is not valid | Not normalisable to E.164 (spec patients R1); `details.fields` names `phone`; the value is never echoed | Register and edit (M2-P2); `make psql` on the request ID, not the number |
| `PAT_PHONE_EXISTS` | 409 | Patients already use this number | The clinic has patients on this phone (families share phones); `details.candidates` lists up to 10 (`id`, `code`, `full_name`, `age_years`) for the signed-in staff member. Resend with `confirm_new: true` to register another person. Also the loser of two simultaneous registrations of one new number (R9, AC6) | Log `patient.duplicate_phone_offered` (a count, never names); registration flow (FR-PAT-02, M2-P2) |
| `PAT_GUARDIAN_REQUIRED` | 422 | A parent or guardian's name is required for a patient under 18 | Age < 18 on the registration (or edit) date without a `guardian_name`; the phone is the guardian's (spec patients R3, D1). Raised by the domain in M2-P1 | FR-PAT-06; the age is computed for the date asked about, not stored |
| `PAT_OPTED_OUT` | 409 | This patient asked not to be messaged. Opt them back in to record new consent. | Recording consent for a patient who is opted out (spec R6, M2-P3 decision A); nothing changed | `GET /patients/{id}` shows `opted_out_at`; the way back is `POST /patients/{id}/opt-in`, which takes the new consent |
| `PAT_NOT_OPTED_OUT` | 409 | This patient has not opted out. Record consent instead. | Opt-in for a patient with no opt-out (M2-P3) | `opted_out` on the patient; use `PUT /patients/{id}/consent` |
| `PAT_IMPORT_INVALID` | 422 | The import file cannot be read. Nothing was imported. | The file as a whole is unusable (spec R8, M2-P4): a header missing a column, naming an unknown or repeated one, not UTF-8, broken CSV quoting, no data rows, or more than 5,000. `details.problems` lists fixed sentences naming columns or positions, never the file's text. Bad *rows* are not this error: they are in the 200 report's `errors` | Log `patient.import_dry_run` / `patient.import_committed` (counts only); RUNBOOK §10; fix the file and dry-run again |

## Appointments and queue (M3)

| Code | HTTP | Meaning | Likely cause | Where to look |
|---|---|---|---|---|
| `SCH_INVALID_BLOCK` | 422 | This block cannot be scheduled | A block or extra session shorter than 15 minutes or longer than 12 hours (an end at or before the start means the next day, so 13:00-10:00 is 21 hours), a slot length that does not divide it, or the value the booking mode needs missing (slot length for SLOTS, capacity for TOKENS). `details.reason` says which; `details.index` points into the request's `blocks` (spec R14, M3-P1) | The request body; the clinic's `booking_mode` |
| `SCH_OVERLAP` | 409 | Two of this doctor's blocks overlap | Two weekly blocks overlap, also across midnight (an overnight block into the next morning) and from Sunday into Monday (`details.first`/`second` index the blocks); or an extra session overlaps what the rules plan that day, the day before or the day after (R15) | `GET /clinic/doctors/{id}/schedule`; the overnight flag on each block |
| `SCH_LEAVE_EXISTS` | 409 | The doctor already has leave on that date | A second whole-day leave for the same doctor and date (R17) | The schedule's `exceptions` |
| `SCH_MODE_INCOMPATIBLE` | 409 | Every current block needs a slot length (or capacity) for this booking mode | Changing `booking_mode` while a block in force or an upcoming extra lacks the new mode's value (R19); nothing changed | Give every block both values, then change the mode |
| `APT_SLOT_TAKEN` | 409 | That slot was just booked | Another active appointment holds it: expected under contention (FR-APT-04, AC1), backed by a partial unique index | `GET /sessions` shows the slot `available: false`; DEBUGGING §5.5 if it happens without contention |
| `APT_SESSION_FULL` | 409 | This session is full | `booked_count` reached `capacity`, also when a parallel booking took the last place (AC1) | `sessions.booked_count` vs `capacity`; the CHECK keeps them consistent |
| `APT_SLOT_HELD` | 409 | An online request is holding this time | A patient's booking request holds the slot (or the last free places); `details.held_until`, `details.first_name`. Staff may repeat with `override_hold: true` (confirmed in the drawer), which ends the hold and records `appointment.hold_overridden` (M6b-P4, R18, R18a) | `booking_requests WHERE status = 'PENDING' AND hold_expires_at > now()`; the session's `held` list |
| `APT_SESSION_CLOSED` | 409 | The doctor is not available then | The session is `CLOSED` (a leave or a changed block left it with bookings, D10), retired, or its doctor is inactive. Existing bookings there can still be cancelled or rescheduled | The schedule's `exceptions`; `kept_sessions` of the change; `sessions.status` |
| `APT_OUTSIDE_SCHEDULE` | 422 | That time is outside the doctor's hours | `slot_start` is not one of the session's slot starts (R3), e.g. 10:30 in a 60-minute grid | The session's `slots`; the offset sent (any offset is compared as an instant) |
| `APT_IN_PAST` | 422 | That time has already passed | Token mode: the session has ended; slot mode: the slot has ended (D12) | Clock, the clinic timezone (§5.4) |
| `APT_NOT_MODIFIABLE` | 409 | This appointment cannot be cancelled/rescheduled now | Cancel from a status other than `BOOKED`/`ARRIVED` or after the session ended (D14); reschedule from anything but `BOOKED` (D15). `details.status` and `details.action` say which | `appointments.status`; the appointment's `history` |
| `APT_ALREADY_BOOKED` | 409 | This patient is already booked in this session | One active appointment per patient per session (D13), also a double-click; `details.appointment_id` is the existing one | `GET /appointments/{id}`; the patient's `/appointments` |
| `QUE_INVALID_TRANSITION` | 409 | That status change isn't allowed | Not an edge of the state machine (e.g. `COMPLETED → ARRIVED`, AC3), or the screen's `from` is no longer the status: another tab moved the patient first (D18). `details.from` is the real status, `details.to` the one asked | The appointment's `history`; refresh the queue |
| `QUE_WRONG_TIME` | 409 | The queue can't be changed for that time now | `details.reason`: `not_today` (not the session's clinic-local date, and not a running overnight session) or `not_started` (a no-show before the session or slot began) (D19) | Clinic timezone (§5.4); the session's `starts_at` |
| `QUE_NO_SESSION` | 409 | The doctor has no session left today | A walk-in with no open session running or still to start today, or a named `session_id` that is not today's or has ended (D21) | `GET /queue` for today; add an extra session |

## Visits and prescriptions (M4)

| Code | HTTP | Meaning | Likely cause | Where to look |
|---|---|---|---|---|
| `VIS_LOCKED` | 409 | This visit is locked; add an addendum | An edit from 24 h after completion (FR-VIS-05, AC6), or creating, saving or issuing version 1 of its prescription then (M4-P2, 2A); `details.locked_at` | `visits.locked_at`; the server clock |
| `VIS_ALREADY_EXISTS` | 409 | This consultation already has a visit | A second start for the same appointment (two clicks, two tabs); `details.visit_id` is the existing one: open it | `visits.appointment_id` |
| `VIS_NOT_STARTABLE` | 409 | Start the consultation on the queue first | The appointment is not `IN_CONSULTATION` (decision 1A); `details.status` | The appointment's `history` |
| `VIS_NOT_YOURS` | 403 | Only the visit's doctor can change it | A doctor (or owner-doctor) writing another doctor's visit, or a caller with no active doctor profile (spec §2, 3A) | `doctors.user_id`; the visit's `doctor_id` |
| `VIS_STALE` | 409 | This visit was changed elsewhere; reload it and try again | The `PATCH` sent an older `revision`: another tab saved first (4A); `details.revision` is the current one | Reload the visit |
| `VIS_NOT_COMPLETED` | 409 | Edit the visit directly until it is completed | An addendum on an open visit (R3) | `visits.status` |
| `VIS_FILE_REJECTED` | 422 | The report is missing, over 10 MB, or not a PDF, JPEG or PNG; `details.reason` is `type`, `size` or `missing` (M6d-P6) | A Word file or HEIC photo, a renamed file (the type is read from the bytes), a large scan | The file the person chose; nothing is stored |
| `VIS_ATTACHMENT_LIMIT` | 409 | A visit holds at most 20 reports (M6d-P6, R3) | Many pages scanned one by one | Combine pages into one PDF, or delete wrong ones |
| `VIS_ATTACHMENT_NOT_YOURS` | 403 | Only the person who attached a report may delete it (R8) | Someone else tried *Delete* | `visit_attachments.uploaded_by` |
| `VIS_ATTACHMENT_LOCKED` | 409 | More than 24 hours after upload a report cannot be deleted; `details.locked_at` (R8) | A late correction | Attach the right report beside it |
| `VIS_UPLOAD_FAILED` | 503 | Blob storage refused the file; nothing was kept (R4) | Storage down or full | API log `visit.attachment_upload_failed`; RUNBOOK §31 |
| `VIS_ADDENDUM_APPEND_ONLY` | — (database) | — | An `UPDATE`, `DELETE` or `TRUNCATE` of `visit_addenda` (migration 0009); never from the app | The statement's author; RUNBOOK for deliberate corrections |
| `RX_NOT_DRAFT` | 409 | This prescription is already issued; revise it instead | A save, issue or discard of an issued or superseded version (FR-RX-09, AC1); `details.status`. Also raised by the database triggers (migration 0010) for any direct change | `prescriptions.status`; revise from the latest version |
| `RX_EMPTY` | 422 | Add at least one medicine or advice | Issuing a draft with no items and no advice (R4) | The draft's `items`, `advice` |
| `RX_DOCTOR_INCOMPLETE` | 422 | The doctor's profile is missing registration details | A printed field is blank (AC4); `details.fields` names them (comma-separated). The app requires them (I3), so this means data changed outside it | Doctor settings (FR-ORG-02) |
| `RX_STALE` | 409 | This prescription was changed elsewhere; reload it and try again | The `PUT` or issue sent an older `revision` (3A), or a favourite or template `PUT` did (M4-P3); `details.revision` is the current one | Reload it |
| `RX_ALREADY_EXISTS` | 409 | This visit already has a prescription | A second "new prescription" for the visit (1A); `details.prescription_id` | The consultation view's `prescriptions` |
| `RX_DRAFT_EXISTS` | 409 | A revision is already being drafted | Revising while the chain has a draft; `details.prescription_id` is that draft | Continue the draft |
| `RX_NOT_LATEST` | 409 | Revise the latest version | Revising a superseded version; `details.latest_id`. Also printing a superseded version without `CLINICAL_VIEW` (front desk prints only the current one, M4-P4 1A) | The prescription's `versions`, or `GET /patients/{id}/prescriptions` |
| `RX_NOT_ISSUED` | 409 | Only an issued prescription can be printed | A PDF of a draft (spec D6); `details.status` | Ask the doctor to issue it |
| `RX_PDF_BUSY` | 503 | The prescription is being prepared. Try again in a moment | Another download is rendering this version and held the row lock for more than 10 s (R18); `Retry-After: 2` | `rx.pdf_rendered` / `rx.pdf_failed` logs; a stuck transaction (`pg_stat_activity`) |
| `RX_PDF_FAILED` | 500 | The prescription could not be prepared. Try again | Rendering or storing failed (`details.stage`: `render` \| `store`); nothing was stored, so the next download tries again | `rx.pdf_failed` log (IDs and stage only): fonts or Pango in the image, the blob volume's space and permissions, S3 credentials |
| `RX_NAME_TAKEN` | 409 | You already have one with that name | A favourite or template name the doctor already uses, ignoring case and spaces (M4-P3) | `GET /rx-favourites`, `/rx-templates` |
| `RX_LIBRARY_FULL` | 409 | You have reached the limit; delete one first | 200 favourites or 50 templates per doctor; `details.limit` | The doctor's list |

## Clinic applications (M6c-P1)

Spec clinic-onboarding R6-R16. Logged as `application.*` with the application ID, reference and
counts only (never a name, phone, email, registration number or file name).

| Code | HTTP | Meaning | Likely cause | Where to look |
|---|---|---|---|---|
| `ONB_FILE_REJECTED` | 422 | The certificate of doctor N must be a PDF, JPEG or PNG file / at most 5 MB / is required | `details.position` (from 1) and `details.reason` (`type`, `size`, `missing`): the first bytes are not a PDF, JPEG or PNG signature, the file is over 5 MB, or no file for that doctor | The applicant's file; nothing is stored |
| `ONB_CONFIRM_INVALID` | 404 | This link is not valid any more | One answer for an unknown token, a link already used, a link replaced by a newer submission, or 48 hours after the application | `application.confirm_invalid` (`reason` unknown or expired); the applicant applies again |
| `ONB_RATE_LIMITED` | 429 | Too many applications. Please try again later | 5 submissions a day from one address, or 3 a day for one owner phone or email (counted from `clinic_applications`); 20 confirmations a minute from one address; `Retry-After` | `application.rate_limited` with the bucket kind only; RUNBOOK "Clinic applications" |
| `ONB_UPLOAD_FAILED` | 503 | Your files could not be saved | Blob storage refused a write; files already written were deleted and no row was kept | `application.upload_failed`; the storage backend (ADR-0012) |

A form field is `REQ_VALIDATION_FAILED` (422) with `details.fields[].field` naming it, doctors
counted from 1 (`doctors.2.council`); a request that is not `multipart/form-data` is
`REQ_UNSUPPORTED_MEDIA_TYPE` (415) and one over 30 MB `REQ_REQUEST_ENTITY_TOO_LARGE` (413).

The review (M6c-P2, P3; spec R27-R45):

| Code | HTTP | Meaning | Likely cause | Where to look |
|---|---|---|---|---|
| `ONB_ALREADY_TAKEN` | 409 | Another reviewer has already taken this application | Two reviewers pressed *Take* on the same application; the first won | Open it: any reviewer may continue an application under review |
| `ONB_NOT_UNDER_REVIEW` | 409 | This application is not under review | A check, rejection or approval on an application still waiting or already decided | Its status on `/ops/applications/{id}` |

Approving with a doctor not `VERIFIED`, a verification with an answer "no", or verifying a clinic
with no verified active doctor is `REQ_VALIDATION_FAILED` (422) naming the field; a slug in use is
the existing `CLN_SLUG_TAKEN` (409), and nothing is created. An ops user without the route's role
gets `PERM_DENIED` (403).

The listing (M6c-P4; spec R52, R53):

| Code | HTTP | Meaning | Likely cause | Where to look |
|---|---|---|---|---|
| `CLN_LISTING_BLOCKED` | 409 | The clinic cannot be listed yet | `details.problems` (comma-separated): `NOT_ACTIVE`, `NOT_VERIFIED`, `ADDRESS_MISSING`, `NO_BOOKABLE_DOCTOR` | The owner's *Directory* page lists each in words |
| `CLN_DOCTOR_NOT_VERIFIED` | 409 | Only an active doctor verified by MediEase can be shown | The doctor is inactive or not verified (or their registration changed, R46) | A reviewer verifies the doctor (RUNBOOK 25) |

A booking request withdrawn by a suspension is `DECLINED` with `decline_reason`
`CLINIC_UNAVAILABLE` and `decided_by` `SYSTEM`.

## Billing (M6d)

The fee schedule (M6d-P1; spec billing R1, R3). A price outside 0 to 10 000 000 paise is
`REQ_VALIDATION_FAILED` (422) naming the field.

| Code | HTTP | Meaning | Likely cause | Where to look |
|---|---|---|---|---|
| `BIL_SERVICE_NAME_TAKEN` | 409 | Another active service already has this name (ignoring case); `field` is `name` | A duplicate, or restoring a retired service whose name was reused | The owner's *Fees* page lists the active names |
| `BIL_TOO_MANY_SERVICES` | 409 | A clinic has 100 services at most, retired ones included | A clinic adding a service per patient or per test | Retire and reuse services; RUNBOOK 26 |

Bills and credit notes (M6d-P2; spec billing R13-R30; ADR-0022):

| Code | HTTP | Meaning | Likely cause | Where to look |
|---|---|---|---|---|
| `BIL_NOT_DRAFT` | 409 | Only a draft can be changed, discarded or issued | The bill was issued (perhaps in another tab) | Correct it with a credit note; RUNBOOK 27 |
| `BIL_NOT_ISSUED` | 409 | Only an issued bill can be credited (or paid, P3) | A draft, a cancelled bill, or a credit note | The bill's state on its page |
| `BIL_EMPTY` | 409 | A bill needs a line before it is issued | An empty draft | Add a line |
| `BIL_LINE_ALREADY_CREDITED` | 409 | A chosen line is already credited or not on the bill | Two people correcting at once | The bill's credit notes |
| `BIL_VISIT_BILLED` | 409 | The visit already has an open bill; `details.bill_id` names it | *Bill this visit* pressed twice | The queue opens that bill |
| `BIL_VISIT_NOT_COMPLETED` | 409 | A visit is billed once the consultation is completed | The doctor has not completed it | Bill without the visit, or wait |
| `BIL_NOT_YOURS` | 403 | A doctor bills and lists only their own consultations | Drafting for, or filtering by, another doctor | The front desk or the owner bills it |

Payments (M6d-P3; spec billing R31-R36):

| Code | HTTP | Meaning | Likely cause | Where to look |
|---|---|---|---|---|
| `BIL_PAYMENT_TOO_LARGE` | 409 | More than the balance (or, for a refund, than is owed back); `details.most_paise` | A second payment in another tab, or a refund without a credit note | The bill's balance |
| `BIL_VOID_TOO_LATE` | 409 | Only a payment of today can be voided | Correcting yesterday's collection | A credit note and a refund; RUNBOOK 28 |
| `BIL_ALREADY_VOIDED` | 409 | The payment is already voided | Two people correcting at once | The bill's payments |
| `BIL_VOID_REFUNDED` | 409 | A refund came out of this payment | Voiding the payment before the refund | Void the refund first |
| `BIL_RECEIPT_NOT_READY` | 409 | A draft has no receipt or receipt link (M6d-P4) | Printing before *Issue bill* | Issue the bill first |

Receipt links use the patient-link codes (`LINK_INVALID`, `LINK_CHALLENGE_*`, `LINK_LOCKED`,
`LINK_RATE_LIMITED`, `LINK_NOT_LOCKED`): a receipt token on a prescription route, or the other way
round, is `LINK_INVALID`.

## Plans and limits (M6d-P7)

Spec `docs/specs/plans-and-trial.md` R4, R8.

| Code | HTTP | Meaning | Likely cause | Where to look |
|---|---|---|---|---|
| `SUB_LIMIT_REACHED` | 409 | The plan has no room for another doctor or person; `details.plan`, `limit` (`doctors` or `users`), `allowed` | Adding a doctor, inviting or bringing back a member, or accepting an invitation on a full plan | `clinic_subscriptions.plan`; ops change the plan (RUNBOOK §32) |
| `SUB_PLAN_TOO_SMALL` | 409 | Ops chose a plan smaller than what the clinic uses; `details.limit`, `allowed`, `used` | Downgrading a clinic with more doctors or people than the plan allows | Deactivate doctors or members first, or keep the plan |
| `SUB_INVOICE_NOT_DRAFT` | 409 | Only a draft invoice can be issued or voided | Ops issued or voided an invoice already issued, paid or void (perhaps in another tab) | Reload the invoice; an issued or paid one is corrected with *Cancel with credit note* |
| `SUB_INVOICE_NOT_CANCELLABLE` | 409 | Only an issued or paid invoice can be cancelled with a credit note | Ops cancelled a draft, a void one or one already cancelled (perhaps in another tab) | Void a draft instead; reload to see the credit note already issued |
| `SUB_INVOICE_NOT_ISSUED` | 409 | Only an issued, unpaid invoice can be marked paid | Ops marked a draft, a void or an already paid invoice paid | Issue the draft first, or reload |
| `SUB_MONTH_NOT_ENDED` | 422 | Ops asked for a draft of the clinic's current month, or a later one | "Draft a month" (or the API) with a month that has not ended in the clinic's timezone | Wait until the month ends; the month-end job drafts it the next day |
| `SUB_NOTHING_TO_INVOICE` | 409 | Ops asked for a draft of a month that already has an open invoice, or has nothing to charge | Drafting a month again before voiding its draft, or a month inside the trial | Void the open draft first; a month in the trial owes nothing |
| `SUB_USAGE_APPEND_ONLY` | — (database) | `messaging_usage` refused an UPDATE, DELETE or TRUNCATE | Code or a person tried to change the usage ledger | The ledger is append-only (FR-BIL-WA-02); never change it by hand |

## Patient links (M4)

| Code | HTTP | Meaning | Likely cause | Where to look |
|---|---|---|---|---|
| `LINK_INVALID` | 404 | This link isn't valid | Tampered or garbled token, a claim that disagrees with the row, another clinic, or a signing key removed (M4-P5) | DEBUGGING §5.9; `scripts/inspect_link_token.py` |
| `LINK_EXPIRED` | 410 | This link has expired | Past `patient_links.expires_at` (90 days) | Replace the link |
| `LINK_REVOKED` | 410 | This link is no longer active | Replaced by staff | `patient_links.revoked_at` |
| `LINK_CHALLENGE_FAILED` | 401 | Those digits don't match | Wrong last 4 digits; `details.attempts_left` | `patient_links.failed_challenges`, `patient_link.challenge_failed` |
| `LINK_LOCKED` | 423 | Too many attempts. Please contact the clinic | 5 wrong answers; every later attempt, right or wrong (AC3) | Staff reset: `POST /prescriptions/{id}/link/reset` |
| `LINK_CHALLENGE_REQUIRED` | 401 | Enter the last 4 digits of your phone number first | No view token, another link's, a forged one, or the 30 minutes ended | The page asks again |
| `LINK_RATE_LIMITED` | 429 | Too many requests. Please wait a moment | > 20 a minute for one link or > 300 from one caller; `Retry-After` | `public_rate_limits` |
| `LINK_NOT_LOCKED` | 409 | This link is not locked | Reset of a link that is not locked (staff) | The link's `locked` |

**The live token link (M6b-P6, ADR-0019)** adds no code. `GET /public/queue/{token}` answers
`LINK_INVALID` (404: not our signature, not a queue token, or the appointment is gone),
`LINK_EXPIRED` (410: before the session's day or more than 2 hours after it ends) and
`LINK_RATE_LIMITED` (429: over 120 reads a minute from one caller or 30 for one link; logged as
`live_queue.rate_limited`). Issuing one for a cancelled or ended appointment is `REQ_VALIDATION_FAILED`
(422); the portal's route answers another account's appointment with `REQ_NOT_FOUND`.
Patient notifications reuse `REQ_NOT_FOUND` (another account's notice) and `REQ_VALIDATION_FAILED`
(email switched on for a kind that has no email). A failed booking email is a job failure
(`EMAIL_*`, retried as for other emails), never an error to the patient.

## Reminders, messaging, webhooks, jobs (M5)

| Code | HTTP | Meaning | Likely cause | Where to look |
|---|---|---|---|---|
| `REM_NO_CONSENT` | 409 | Patient hasn't agreed to messages | Consent false or opted out, and (M7e-E4) no app account linked to the record | Patient consent; the profile's patient app section |
| `REM_IN_PAST` | 422 | The follow-up date is not after today | Client/timezone | Clock, clinic timezone |
| `REM_CLINIC_PHONE_MISSING` | 409 (or on a reminder) | The clinic has no phone number, which `follow_up_due` needs (M5-P4 decision 6A): manual reminders are refused; an automatic one becomes `FAILED` with this code at send time | Phone not entered at onboarding | Clinic settings |
| `REM_NOT_SCHEDULED` | 409 | The reminder was sent, cancelled or skipped and can no longer be changed (M5-P4) | A stale screen | The reminder's status |
| `REM_FOLLOWS_APPOINTMENT` | 409 | This reminder follows its appointment: move the appointment instead (M6a-P8) | `PATCH /reminders/{id}` with `follow_up_date` on an appointment reminder; cancelling it is still allowed | The reminder's `kind` and `appointment_id`; reschedule the appointment |
| `REM_APPOINTMENT_CHANGED` | — (on a reminder) | M6a-P8: an appointment reminder was cancelled by the system at send time, with no message, because the appointment is no longer `BOOKED` or its session is no longer `OPEN` | An arrival, a no-show or a cancellation not seen earlier, or a session closed by leave or a schedule change | `reminders.error_code`; the appointment's `history`; `sessions.status`; RUNBOOK §22 |
| `REM_TOO_LATE` | — (on a reminder) | M6a-P8: an appointment reminder was cancelled by the system because by the time it could go outside the quiet hours (21:00–08:00) the visit had started | The worker ran it late (an outage); a reminder that could not go before the visit is not scheduled in the first place | `reminders.error_code`, `due_at`; RUNBOOK §22 |
| `MSG_TEMPLATE_NOT_FOUND` | — (job) | Template missing at provider | Name/language not approved | Meta template manager, `templates.yaml` |
| `MSG_TEMPLATE_PARAMS` | — (job) | Template variables mismatch | Count/order differs from approved template | DEBUGGING §5.7 |
| `MSG_RECIPIENT_INVALID` | — (job) | Number can't receive WhatsApp | Not on WhatsApp / invalid | A reminder falls back to one SMS when `MESSAGING_SMS_FALLBACK_ENABLED` and the patient consented to SMS (FR-REM-06, M5-P5) |
| `MSG_PROVIDER_RATE_LIMIT` | — (job) | Provider throttled us | Burst sending | Job retries with backoff |
| `MSG_PROVIDER_UNAVAILABLE` | — (job) | Provider error / outage (the provider said so: nothing was sent) | Outage | RUNBOOK "Messaging provider outage" |
| `MSG_OUTCOME_UNKNOWN` | — (job, message) | We cannot tell whether the provider accepted the message: a timeout, a lost connection, or a worker that died during the call or before recording it. Never sent again (M5-P2 decision 4A, at most once); the job is `dead` | Provider latency, a crash, a database error after the call | `messages.error_code`, `v_message_health.outcome_unknown`; call the patient if it matters |
| `MSG_NO_CONSENT` | — (message) | A message refused earlier was not retried: the patient no longer allows WhatsApp (or, for the SMS fallback, SMS) | Opt-out or consent withdrawn between attempts | Patient consent |
| `MSG_NOT_APPLICABLE` | — (message) | A message refused earlier was not retried: what it was about no longer applies (appointment cancelled or over, prescription superseded or its link expired) | Normal | The appointment or prescription |
| `MSG_CONNECTION_ERROR` | — (message) | Not sent: the clinic's own WhatsApp number is in error because Meta refused its token (M8-P1). Never retried and never sent from MediEase's number instead; the front desk is told as for any failure | The clinic's token expired or lost its permissions | RUNBOOK §46: get a new token and *Replace…* the number |
| `MSG_CONNECTION_CHECK_FAILED` | 422 | Meta did not confirm the phone number ID and token; nothing was saved. The message says why | A wrong ID, a token for another account, an expired token, or Meta unreachable | Check the values in Meta's WhatsApp Manager; try again |
| `MSG_TEMPLATES_NOT_CONFIRMED` | 422 | Ops did not confirm that MediEase's templates are approved in the clinic's account | The box was left unticked | Confirm with the clinic first; a missing template fails each message |
| `MSG_NUMBER_IN_USE` | 409 | Another clinic's open connection uses this phone number ID | The number was entered for the wrong clinic | Disconnect it from the other clinic first |
| `MSG_NO_CONNECTION` | 409 | The clinic has no WhatsApp connection to disconnect | Already disconnected, perhaps in another tab | Reload |
| `MSG_CHANNEL_DISABLED` | — (message, info) | Not sent: messaging is switched off for this deployment (M9-P1). The message is closed as `FAILED`, the job ends normally (no retry, no dead job), and there is no "message failed" alert and no SMS fallback | `MESSAGING_PROVIDER=disabled`, set while Meta blocks sending | `make config-check`; set `whatsapp_cloud` once WhatsApp may send |
| `MSG_QUIET_HOURS_DEFERRED` | — (info) | Deferred to 08:00 | FR-REM-04 — expected | Job `run_at` |
| `WH_SIGNATURE_INVALID` | 401 | Webhook rejected | Wrong secret or body re-serialised; or `WHATSAPP_APP_SECRET` is empty (the webhook then refuses everything) | DEBUGGING §5.8 |
| `WH_VERIFY_FAILED` | 403 | Meta's subscription challenge refused (M5-P3) | `WHATSAPP_VERIFY_TOKEN` differs from the token entered in Meta's webhook settings, or is empty | RUNBOOK §9 |
| `WH_RATE_LIMITED` | 429 | More than 600 webhook requests a minute from one caller (M5-P3) | A flood, or a misbehaving proxy; `Retry-After` | `public_rate_limits` |
| `WH_UNMATCHED` | — (event) | A status found no message after the job's five attempts (M5-P3) | A message sent outside this system with our number, or a database restored without recent rows | `webhook_events.error_code` |
| `WH_STOP_UNMATCHED` | — (event, info) | A STOP reply opted nobody out (M5-P5): no clinic has messaged a patient with that number, or the number was hidden and the reply answered none of our messages | A wrong number, a patient whose number changed, a WhatsApp username | `webhook_events.error_code`, `webhook.stop_unmatched` log (no number); opt the patient out by hand if they ask the clinic |
| `MSG_PROVIDER_AUTH` | — (job) | Meta refused our credentials (M5-P3): not retried, logged as an error | `WHATSAPP_ACCESS_TOKEN` expired or lost its permissions; phone number ID wrong | RUNBOOK §9; Meta Business Manager |
| `MSG_PROVIDER_REJECTED` | — (job, message) | Meta refused the message with a code we do not map (M5-P3): not retried | A new or rare Meta error | `messaging.whatsapp_refused` log (`meta_code`) |
| `WH_UNKNOWN_EVENT` | 200 (ignored) | Event type not handled | New provider event | `webhook_events` |
| `JOB_MAX_ATTEMPTS` | — (job) | Job moved to dead | Repeated failure; see `last_error_code` | Ops console dead jobs |
| `JOB_HANDLER_MISSING` | — (job) | No handler for job kind | Deploy mismatch between api and worker: retried like any failure, so a newer API's jobs wait for the worker to catch up | Worker version (`docker compose images worker`) |
| `JOB_HANDLER_ERROR` | — (job) | A handler failed unexpectedly | A bug or an outage inside a handler; retried with back-off. The log has the exception's type only, never its message | `job.handler_error` in the worker log; `last_error_code` |
| `JOB_LOCK_EXPIRED` | — (job) | The worker holding the job stopped renewing its lock | The worker was killed or lost its database; the attempt is already counted, the reaper requeues (or kills at `max_attempts`) | `job.lock_expired` in the log; `docker compose ps worker` |
| `JOB_CLINIC_SUSPENDED` | — (job) | The clinic is suspended | The job was cancelled, not run; a reminder revised or a clinic unsuspended can enqueue its key again | `jobs.state = 'cancelled'` |

## Audit log (M6a-P8)

| Code | HTTP | Meaning | Likely cause | Where to look |
|---|---|---|---|---|
| `AUD_RANGE_TOO_LONG` | 422 | Choose a shorter range | `GET /audit-events` or its export over more than 92 days, or an export of more than 20,000 rows (FR-AUD-03) | The request's `from` and `to` (clinic calendar days, both included); export a shorter range |

## The assistant (M7a)

Spec `assistant.md` R2, R8, R11. A context that is not the caller's (another account's
prescription or upload) is the generic `REQ_NOT_FOUND` (404); a malformed conversation is
`REQ_VALIDATION_FAILED` (422). On confirm, the action's own codes come back as from its endpoint
(for example `APT_SLOT_TAKEN`, `PRT_UNVERIFIED_ACCOUNT`).

| Code | HTTP | Meaning | Likely cause | Where to look |
|---|---|---|---|---|
| `AI_UNAVAILABLE` | 503 | The assistant is not available right now | The model timed out (`LLM_TIMEOUT_SECONDS`), the provider failed or answered something unreadable, or the key is wrong (401 from the provider) | `assistant.llm_failed` with `status`, `kind` and the provider's `code` (M7c-P7: `tool_use_failed` is retried once, `assistant.llm_retried`); the provider's status page; `LLM_*` settings. Patients see a plain explanation and their message back in the box, without the reference (assistant R26) |
| `AI_PROVIDER_BUSY` | 503 (Retry-After) | The assistant is busy; try in a minute | The provider's own rate limit (Groq's free tier allows about 30 requests a minute) | `assistant.llm_failed status=429`; the provider plan |
| `AI_RATE_LIMITED` | 429 (Retry-After) | Too many messages | More than 12 turns a minute from one account or staff user | `public_rate_limits` bucket `assistant:<caller>:<id>` |
| `AI_PROPOSAL_INVALID` | 404 | This confirmation is no longer valid | The token expired (10 minutes), was altered, belongs to another account, user or clinic, or names an action the caller no longer has | `assistant.proposal_refused` with `reason` |
| `AI_PROPOSAL_USED` | 409 | This was already confirmed | The same proposal confirmed twice (a double click, a replay) | `public_rate_limits` bucket `assistant-proposal:<jti>` |

## Prescription uploads (M7b)

Spec `prescription-uploads.md` §10. Another account's upload is the generic `REQ_NOT_FOUND`
(404). An oversized request is `REQ_REQUEST_ENTITY_TOO_LARGE` (413) on both origins (issue #30);
a request that is not multipart is `REQ_UNSUPPORTED_MEDIA_TYPE` (415); answering the last-4 check
needs a verified email (`PRT_UNVERIFIED_ACCOUNT`, 403). Logs carry the upload ID, states, codes
and counts, never the file name, the code read or anything else from the file.

| Code | HTTP | Meaning | Likely cause | Where to look |
|---|---|---|---|---|
| `UPL_FILE_REJECTED` | 422 | Upload a PDF, JPEG or PNG of at most 10 MB | `details.reason` `type`, `size` or `missing`: the bytes are not one of the three types | `domain/shared/files.py` |
| `UPL_RATE_LIMITED` | 429 (Retry-After) | Too many uploads | More than 10 uploads or codes an hour from the account, or 30 from one caller (`challenge`: 20 an hour) | `public_rate_limits` buckets `upl-upload:`, `upl-challenge:`, `upl-ip:` |
| `UPL_TOO_MANY` | 409 | Wait for your other uploads | Three of the account's uploads are still being checked | `upload.received`; the upload worker's health |
| `UPL_UPLOAD_FAILED` | 503 | The upload could not be saved | The blob store refused the write; nothing was kept | `upload.store_failed`; storage settings |
| `UPL_CHALLENGE_FAILED` | 401 | Those digits do not match | Wrong digits, or no link or prescription to check against: the same answer for both (`details.attempts_left`) | `upload.challenge_failed`; the chain's `patient_links` row |
| `UPL_NOT_AWAITING` | 409 | Not waiting for the digits | The upload is verified, rejected or still being checked | the upload's state |
| `UPL_NOT_VERIFIED` | 409 | Not verified | The assistant was given an upload that is not verified, was withdrawn or is past its 24 hours | `prescription_uploads.state`, `expires_at` |
| `UPL_SELECTION_REQUIRED` | 409 | Choose a version first | A superseded upload with no version chosen | `prescription_uploads.selected_id` |

Rejection codes (an upload's `rejection_code`, not HTTP errors): `UPL_INFECTED` (ClamAV found
malware), `UPL_SCAN_UNAVAILABLE` (clamd unreachable on the last of 4 attempts), `UPL_NO_IDENTIFIER`
(no MediEase QR or printed code), `UPL_AMBIGUOUS` (two different IDs), `UPL_UNREADABLE` (damaged,
password-protected, over 50 pages or 40 megapixels), `UPL_LOCKED` (5 wrong digits),
`UPL_ABANDONED`, `UPL_EXPIRED` (the sweep), `UPL_WITHDRAWN` (the user), `UPL_FILE_MISSING` (the
quarantined file was gone when the job ran).

## Web push (M7e)

Spec `web-push.md` R10-R21 and (delivery, M7e-E3) R30-R38, ADR-0025. A bad endpoint or key is
the generic `REQ_VALIDATION_FAILED` (422) naming `endpoint`, `keys.p256dh` or `keys.auth`;
another person's device is `REQ_NOT_FOUND` (404). Logs carry the owner kind and the device ID,
never the endpoint, the keys, the words of a push or the user agent.

| Code | HTTP | Meaning | Likely cause | Where to look |
|---|---|---|---|---|
| `PSH_TOO_MANY_DEVICES` | 409 | Notifications are on for 10 devices; turn one off first | The person has 10 active devices | `push_subscriptions` by `account_id` or `user_id` |
| `PSH_RATE_LIMITED` | 429 (Retry-After) | Too many attempts | More than 30 subscribe calls an hour from one person (a client loop) | `push.rate_limited`; `public_rate_limits` bucket `push-sub:` |
| `PSH_SERVICE_RATE_LIMITED` | job (retried) | The browser's push service asked us to slow down | 429 from FCM, Mozilla or Apple: a burst of notices; retried on the job's backoff (M7e-E3, R36) | `push.failed` with `code`, `status`, `device_id`; `jobs.last_error_code` for kind `send_push` |
| `PSH_SERVICE_UNAVAILABLE` | job (retried) | The push service did not answer | 5xx, a 10-second timeout or no connection (the worker's network, or the service down); retried, then dead | `push.failed`; the worker's outbound network; the push service's status page |
| `PSH_REFUSED` | job (dead) | The push service refused the message | 400/403/413, a redirect, or (from E5) browser keys that cannot be encrypted for: most often `VAPID_PRIVATE_KEY` not the pair the browser subscribed with (403), or the device was subscribed under an old `VAPID_PUBLIC_KEY`; not retried | `push.failed` `status`; `make config-check`; a changed key pair means every device must turn push on again (RUNBOOK §36) |

A 404 or 410 from the push service is not an error: the browser unsubscribed, so the device is
disabled with reason `EXPIRED` (`push.device_expired`) and the job succeeds (R34). A device the
worker cannot decrypt (its `MESSAGING_PHONE_KEYS` key was removed) is skipped, `push.skipped`
`reason=unreadable`.

