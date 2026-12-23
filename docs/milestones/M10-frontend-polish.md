# M10 — Frontend polish

A milestone of small, per-surface phases that bring the shipped product's frontend up to the
redesign the developer prepared in `mediease_redesign_all_portals/` (per-portal HTML and the
dark-mode spec `mediease_dark_mode_design.md`). Design direction, tokens, type, motion, voice and
components are already fixed in `DESIGN.md` and `PRODUCT.md`; this milestone refines and redesigns
surfaces within that system, and adds dark mode.

One issue, one branch and one PR per phase (the recent M9 pattern), the developer merges.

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
| P1 | Landing pricing: new prices and the monthly/yearly toggle | ▶ 22 Dec 2026 (issue #94, `m10/94-pricing`) |
| P2a | Theming foundation: dark tokens in `@theme`, the Sun/Moon header toggle, an Appearance setting, FOUC guard | ▶ 23 Dec 2026 (issue #98, `m10/98-dark-foundation`) |
| P2b | Ops console + the shared shell: collapsible sidebar, remove "demo", ops redesign | todo |
| P3 | Sign-in: one entry, patient split styled like staff, reachable from the landing top | todo |
| P4 | Patient portal (mobile, 200 KB budget) | todo |
| P5 | Clinic screens (front desk, doctor, owner) | todo |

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
