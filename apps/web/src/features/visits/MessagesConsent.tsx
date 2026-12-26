import { MessageSquareText } from "lucide-react";

import { StatusBadge, type Tone } from "@/components/ui/StatusBadge";
import { consentSummary } from "@/features/patients/ConsentPanel";
import type { Patient } from "@/features/patients/fields";
import { formatPhone } from "@/lib/format/phone";
import { formatDateTime } from "@/lib/format/time";

import { CARD, CARD_TITLE } from "./card";

/**
 * M10-P5b (issue #110, developer's Q6): what the patient allowed for messages, read-only, and who
 * to call when a message that did not arrive mattered. Changing consent stays on the patient's
 * profile (ConsentPanel), where it is recorded and audited.
 */
export function MessagesConsent({ patient, timeZone }: Readonly<{ patient: Patient; timeZone: string }>) {
  const summary = consentSummary(patient);
  const tone: Tone = patient.opted_out || summary === "Declined" ? "missed" : patient.consent_recorded_at === null ? "neutral" : "done";
  return (
    <section aria-labelledby="consent-heading" className={CARD}>
      <div className="consult-card-head">
        <h2 id="consent-heading" className={CARD_TITLE}>
          <MessageSquareText aria-hidden="true" className="size-5 text-brand-700" />
          Messages consent
        </h2>
        <StatusBadge tone={tone}>{summary}</StatusBadge>
      </div>
      {patient.consent_recorded_at !== null && (
        <p className="text-sm text-slate-700">Recorded {formatDateTime(patient.consent_recorded_at, timeZone)}.</p>
      )}
      <p className="consult-call">
        Call {patient.is_minor ? "the parent or guardian" : "the patient"} on{" "}
        <a href={`tel:${patient.phone_e164}`}>{formatPhone(patient.phone_e164)}</a> if a message that did not arrive mattered.
      </p>
    </section>
  );
}
