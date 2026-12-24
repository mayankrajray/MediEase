"use client";

import Link from "next/link";
import { useRef, useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react";

import { useFocusOnError } from "@/components/useFocusOnError";
import { ErrorNotice } from "@/features/auth/ErrorNotice";
import { useSession } from "@/features/auth/SessionProvider";
import { ApiError, type PostResponse } from "@/lib/api/client";
import { fieldErrors } from "@/lib/api/field-errors";
import { sessionPost } from "@/lib/auth/refresh";

import { emptyToNull, parseSpecialties, suggestSlug } from "@/features/ops/fields";

import { OpsField } from "../OpsField";

export type NewClinicResult = PostResponse<"/api/v1/ops/clinics">;

const CLN_SLUG_TAKEN = "CLN_SLUG_TAKEN";

/**
 * Step 1: create the clinic (`POST /ops/clinics`). FR-ORG-01, FR-OPS-01. M10-P2c (issue #102): the
 * form beside the *Live onboarding preview* (the public link, a sample patient code, the time zone),
 * as mediease_ops_redesign.html draws it.
 */
export function ClinicStep({ onCreated, title }: { onCreated: (clinic: NewClinicResult) => void; title: ReactNode }) {
  const { endSession } = useSession();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);
  const [timezone, setTimezone] = useState("Asia/Kolkata");
  const [phone, setPhone] = useState("");
  const [addressLine, setAddressLine] = useState("");
  const [city, setCity] = useState("");
  const [state, setState] = useState("");
  const [pincode, setPincode] = useState("");
  const [specialties, setSpecialties] = useState("");
  const [codePrefix, setCodePrefix] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const container = useRef<HTMLDivElement>(null);
  useFocusOnError(error, container);

  const problems = fieldErrors(error);
  const slugTaken = error instanceof ApiError && error.code === CLN_SLUG_TAKEN;
  const alertError = error !== null && !slugTaken && Object.keys(problems).length === 0;

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const { data } = await sessionPost("/api/v1/ops/clinics", {
        name: name.trim(),
        slug: slug.trim(),
        timezone: emptyToNull(timezone),
        phone: emptyToNull(phone),
        address_line: emptyToNull(addressLine),
        city: emptyToNull(city),
        state: emptyToNull(state),
        pincode: emptyToNull(pincode),
        specialties: parseSpecialties(specialties),
        patient_code_prefix: emptyToNull(codePrefix),
      });
      onCreated(data);
    } catch (failure) {
      if (!endSession(failure)) setError(failure);
      setSubmitting(false);
    }
  }

  return (
    <div ref={container} className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
      <form
        onSubmit={(event) => void onSubmit(event)}
        className="space-y-5 rounded-xl border border-line bg-surface p-6 lg:col-span-8"
        noValidate
      >
        <div>
          {title}
          <p className="text-sm text-slate-600">Enter core clinic details to generate its public booking link and patient code format.</p>
        </div>
        {alertError && <ErrorNotice error={error} />}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <OpsField
            id="clinic-name"
            label="Clinic name"
            required
            placeholder="e.g. Sunrise Care Clinic"
            value={name}
            maxLength={200}
            error={problems["name"]}
            onChange={(value) => {
              setName(value);
              if (!slugEdited) setSlug(suggestSlug(value));
            }}
          />
          <OpsField
            id="clinic-slug"
            label="Clinic URL name"
            required
            placeholder="e.g. sunrise-care-clinic"
            value={slug}
            maxLength={63}
            hint="Lower-case words joined by hyphens. It appears in public links later, so it cannot be changed."
            error={slugTaken && error instanceof ApiError ? error.message : problems["slug"]}
            onChange={(value) => {
              setSlug(value);
              setSlugEdited(true);
            }}
          />
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <OpsField
            id="clinic-timezone"
            label="Time zone"
            value={timezone}
            error={problems["timezone"]}
            onChange={setTimezone}
          />
          <OpsField
            id="clinic-phone"
            label="Clinic phone"
            placeholder="+91 98765 43210"
            type="tel"
            inputMode="tel"
            maxLength={20}
            value={phone}
            error={problems["phone"]}
            onChange={setPhone}
          />
        </div>
        <OpsField
          id="clinic-address"
          label="Address"
          placeholder="Street, landmark, locality"
          maxLength={300}
          value={addressLine}
          error={problems["address_line"]}
          onChange={setAddressLine}
        />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <OpsField id="clinic-city" label="City" placeholder="Gurugram" maxLength={100} value={city} error={problems["city"]} onChange={setCity} />
          <OpsField id="clinic-state" label="State" placeholder="Haryana" maxLength={100} value={state} error={problems["state"]} onChange={setState} />
          <OpsField
            id="clinic-pincode"
            label="Pincode"
            placeholder="122105"
            inputMode="numeric"
            maxLength={6}
            value={pincode}
            error={problems["pincode"]}
            onChange={setPincode}
          />
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <OpsField
            id="clinic-specialties"
            label="Specialties"
            placeholder="General Medicine, Paediatrics"
            hint="Separate with commas, for example General Medicine, Paediatrics."
            value={specialties}
            error={problems["specialties"]}
            onChange={setSpecialties}
          />
          <OpsField
            id="clinic-code-prefix"
            label="Patient code prefix"
            placeholder="SC"
            uppercase
            maxLength={4}
            value={codePrefix}
            hint="2 to 4 capital letters, as in SC-0001. Leave empty to derive it from the clinic name."
            error={problems["patient_code_prefix"]}
            onChange={(value) => setCodePrefix(value.toUpperCase())}
          />
        </div>
        <div className="flex items-center justify-end gap-3 border-t border-line pt-3">
          <Link
            href="/ops"
            className="rounded-lg border border-slate-300 bg-surface px-4 py-2 text-sm font-semibold text-slate-900 transition-colors hover:bg-surface-muted"
          >
            Cancel
          </Link>
          <button
            type="submit"
            disabled={submitting}
            className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-slate-400 motion-reduce:transition-none"
          >
            {submitting ? "Creating…" : "Create clinic and continue"}
          </button>
        </div>
      </form>
      <Preview name={name} slug={slug} prefix={codePrefix} timezone={timezone} />
    </div>
  );
}

/** "Sunrise Care Clinic" is "SCC": the API's rule (domain/patients/code.py ``derive_code_prefix``). */
export function previewPrefix(name: string): string {
  const words = name.match(/[A-Za-z]+/g) ?? [];
  const initials = words
    .slice(0, 4)
    .map((word) => word.charAt(0))
    .join("")
    .toUpperCase();
  if (initials.length >= 2) return initials;
  const letters = words.join("").toUpperCase();
  return letters.length >= 2 ? letters.slice(0, 2) : "CL";
}

const noChanges = () => () => {};

function Preview({ name, slug, prefix, timezone }: { name: string; slug: string; prefix: string; timezone: string }) {
  // The page's own host in the browser (empty while rendering on the server), so the preview shows
  // the link patients will use.
  const host = useSyncExternalStore(noChanges, () => window.location.host, () => "");
  const shownName = name.trim() || "New Clinic";
  const shownSlug = slug.trim() || suggestSlug(name) || "clinic-url";
  const code = `${(prefix.trim() || previewPrefix(shownName)).slice(0, 4)}-0001`;
  return (
    <aside aria-label="Live onboarding preview" className="space-y-4 rounded-xl border border-line bg-surface p-5 lg:sticky lg:top-[124px] lg:col-span-4">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold uppercase tracking-wide text-slate-600">Live onboarding preview</span>
        <span className="rounded-full border border-brand-200 bg-brand-50 px-2 py-0.5 text-xs font-semibold text-brand-900">Step 1 of 3</span>
      </div>
      <div className="space-y-2.5 rounded-lg border border-line bg-surface-muted/70 p-4">
        <p className="text-base font-bold text-slate-900">{shownName}</p>
        <div className="break-all text-xs text-slate-600">
          <span className="font-semibold text-slate-900">Public link:</span>{" "}
          <span className="font-medium text-brand-800">{`${host}/c/${shownSlug}`}</span>
        </div>
        <div className="text-xs text-slate-600">
          <span className="font-semibold text-slate-900">Sample patient ID:</span>{" "}
          <code className="rounded border border-line bg-surface px-1.5 py-0.5 font-semibold text-slate-900">{code}</code>
        </div>
        <div className="text-xs text-slate-600">
          <span className="font-semibold text-slate-900">Time zone:</span> <span>{timezone.trim() || "Asia/Kolkata"}</span>
        </div>
      </div>
      <p className="text-xs leading-relaxed text-slate-500">
        After Step 1, you&apos;ll add verified doctors with their medical council registration numbers (Step 2) and send the clinic owner
        invitation (Step 3).
      </p>
    </aside>
  );
}
