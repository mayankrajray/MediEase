# DEVELOPER_ACTIONS.md — what the developer does by hand

Steps the agent cannot do: on the VM, in the Google Cloud Console, or with real accounts. Each
phase adds its own section when it is built; tick a box when it is done and tell the agent the
result (it records the evidence in the M9 design). Open items stay here until ticked.

The VM runs the code of one branch. **Step 0 of each section** puts that code on the VM.

---

## M9-P1 — Go live (left open on 14 Nov 2026)

- [ ] Add the mentor's Gmail as a test user of the Google OAuth consent screen (Console → APIs &
      Services → OAuth consent screen → Test users).
- [ ] Confirm the nightly backup ran by itself (03:00 IST):
      `journalctl -u mediease-backup.service -n 5` ends with `backup: done`.

## M9-P2 — Alerts (built 27 Nov 2026; RUNBOOK §41)

- [x] **0. Put the code on the VM** (in `/opt/mediease`). Until PR #87 is merged:
      `git fetch && git checkout m9/86-alerting-security && git pull && make up`.
      After the merge: `git checkout main && git pull && make up`.
- [x] **1. The address.** `nano .env`, add `OPS_ALERT_EMAIL=<your address>` (one plain address).
      Then `make config-check` shows `alerts OPS_ALERT_EMAIL` masked, and `make alert-test`
      prints `ops-alert: sent to …`. Check the inbox **and the spam folder**.
- [x] **2. The timer.**
      ```bash
      sudo cp infra/gcp/mediease-watch.service infra/gcp/mediease-watch.timer /etc/systemd/system/
      sudo systemctl daemon-reload && sudo systemctl enable --now mediease-watch.timer
      sudo systemctl start mediease-watch.service && journalctl -u mediease-watch.service -n 10
      ```
      The journal ends with `watch: all clear`. Paste each line on its own: a `sudo` that ends
      up alone on a line runs nothing, and the next `systemctl` then fails with "Access denied".
- [ ] **3. The uptime check** in the Console: Monitoring → Uptime checks → Create, as written in
      RUNBOOK §41 (HTTPS, `mediease.duckdns.org`, path `/ready`, 5 minutes, content contains
      `"database":"ok"`, an email alert policy).
- [ ] **4. Test both, between 08:00 and 22:00 IST.** `docker compose stop api`; within about 10
      minutes you get "[MediEase alert] 1 new" (`[critical] api is not running`) and Google's
      incident email. Then `docker compose start api`; you get "1 resolved" and Google's
      recovery email.

## M9-P3 — Security review (review done 27 Nov 2026; RUNBOOK §15, §42, §43)

- [x] **0. Put the code on the VM**, as in P2 step 0. `make up` also recreates the database
      container with the terse log settings (the data volume is kept; the old log is dropped).
- [x] **1. Leave `SIGN_INS_PER_MINUTE` out of the VM's `.env`** (the default, 30, is the
      production value). Check: `grep SIGN_INS .env` prints nothing or `SIGN_INS_PER_MINUTE=30`.
- [x] **2. The log review on the VM.** A day after step 0: `bash scripts/log-review.sh`. Expected:
      `log-review: nothing phone-, email- or Aadhaar-like in the last 168h` (before step 0 the
      database log may still show old lines; that is what step 0 fixes). Tell the agent the
      output (it holds counts only).
- [ ] **3. Try the patient-data commands once on the demo clinic** (RUNBOOK §43), so you know
      them before a real request arrives:
      ```bash
      make patient-data ARGS="export kesar-bagh-family-clinic KBFC-0002"
      ls -l .exports/                      # the .zip and nothing else
      ```
      Open the zip on your computer with 7-Zip (Windows' own Explorer cannot open AES zips),
      using the password the command printed once, then delete it on the VM:
      `rm .exports/kesar-bagh-family-clinic-kbfc-0002-*.zip`. Do **not** try `erase` on the demo
      clinic unless you are happy to lose that patient's details for the video.
- [ ] **4. Counsel (L-04):** confirm the breach clocks in RUNBOOK §15 and that anonymising (not
      deleting) clinical records on erasure meets the clinics' retention duty.

**Done on the VM (28 Nov 2026):** branch deployed; `OPS_ALERT_EMAIL` set and the test alert
arrived; `grep SIGN_INS .env` empty; `log-review: nothing phone-, email- or Aadhaar-like in the
last 168h`. The first timer install failed because the pasted command broke across lines.

## M9-P5 — Onboarding rehearsal (prepared 28 Nov 2026; RUNBOOK §44)

The rehearsal is yours: the agent prepared the steps and the clock. About 70 minutes in all.

- [ ] **0. Put the code on the VM**, as in P2 step 0 (`make onboarding-report` comes with it).
- [ ] **1. Prepare** (not timed): the invented clinic, doctors and phones, and your Gmail plus
      addresses (`you+rh-owner@gmail.com` and so on), as listed in RUNBOOK §44.
- [ ] **2. Run it** (timed): the seven steps in RUNBOOK §44, from **Create clinic** to the first
      issued prescription. Note anything that slowed you down.
- [ ] **3. Read the clock:** `make onboarding-report SLUG=rehearsal-clinic-<yyyymmdd>` on the VM.
      Expected last line: `total N minutes; target under 60 (G4) MET`.
- [ ] **4. Suspend the test clinic** (ops → Clinics → *Suspend…*, reason *Other*, note
      "onboarding rehearsal").
- [ ] **5. Tell the agent** the report's output and your notes; it records them in the M9 design
      §13 and opens an issue for each real slowdown.

## #92 — Nightly demo data (built 3 Dec 2026; RUNBOOK §37b)

- [ ] **0. Put the code on the VM** after the PR is merged: `git checkout main && git pull && make up`.
- [ ] **1. The list.** `nano /opt/mediease/demo-clinics.txt`, one demo slug per line (for example
      `kesar-bagh-family-clinic`). Then `make demo-daily` shows what tonight's run would add.
- [ ] **2. The timer**, one line at a time, as in RUNBOOK §37b. `systemctl list-timers mediease-demo-daily.timer` shows 00:05.
- [ ] **3. The next morning:** `journalctl -u mediease-demo-daily -n 30` ends with `demo-daily: done`.

## M8 — MediEase's invoices to clinics (P5 built 27 Dec 2026; P6 in progress; issue #122)

What only you can do. The decisions are in `docs/milestones/M8-multi-clinic-whatsapp.md`
(Q1-Q8, Q-P5-1..4, Q-P6-1..5, Q-CN-1..6, Q-P1-1..8); this list is what is left for you.

- [ ] **0. Before deploying M8-P1: `WHATSAPP_TOKEN_KEYS` on the VM.** The API refuses to start in
      production without it. On the VM, `nano .env` and add
      `WHATSAPP_TOKEN_KEYS=<a new Fernet key>` (generate it as RUNBOOK §46 shows; never the
      phone key, never in the repo). Then `make up` and `make config-check`.
- [ ] **P1. Try a real number in Meta's development mode** (optional, before a clinic uses
      it). Locally set `MESSAGING_PROVIDER=whatsapp_cloud` with your test app's values, connect
      the test number to Sample Clinic from the ops console (RUNBOOK §46), book an appointment
      for a patient whose number is on your test list, and check the confirmation arrives.

- [ ] **1. GST, with your accountant.** MediEase has no GSTIN yet, so invoices say "Prices include
      GST" and show no tax line (Q5), and usage is billed at its recorded cost plus 20% under the
      same note (Q-P5-2). Confirm both are right for an unregistered business, and tell the agent
      if not. Registering later means a tax invoice: GSTIN, SAC code, CGST/SGST or IGST.
- [ ] **2. MediEase's details on the invoice** (Q-P6-1, once P6 is merged). On the VM, `nano .env`
      and set `INVOICE_SELLER_NAME`, `INVOICE_SELLER_ADDRESS`, `INVOICE_SELLER_EMAIL` and
      `INVOICE_UPI_ID` (the UPI ID clinics pay to). Then `make up` and `make config-check`, which
      lists them. Never put the real values in the repo.
- [ ] **3. Each month, after the 1st** (RUNBOOK §45): in the ops console,
      *Billing → Invoices*, check each draft (a warning on unpriced or unrecorded messages means
      ask the agent first), issue it, and mark it paid with the UPI reference when the money
      arrives. A clinic not yet paying: void its draft. An earlier month: *Draft a month* on
      the same screen (the clinic's current plan, and only recorded usage, are charged).
      A wrong issued or paid invoice: *Cancel with credit note…* with the reason, settle any
      payment with the clinic yourself (a refund or carried to the corrected invoice), then
      *Draft again* (RUNBOOK §45).
- [ ] **4. The prices and the markup** are ₹2,000 / ₹3,500 / ₹5,000 a month and 20% from 1 Jan 2026
      (migration 0045). To change them, ask the agent for a new row with the date it applies from;
      past invoices keep the old prices.

