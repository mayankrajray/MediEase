"use client";

import { Plus } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";

import { Dialog } from "@/components/Dialog";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/Field";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { ErrorNotice } from "@/features/auth/ErrorNotice";
import { useSession } from "@/features/auth/SessionProvider";
import { ApiError } from "@/lib/api/client";

import { parseSpecialties, useClinicSettingsApi, type Clinic, type ClinicDetailsChange, type Doctor, type DoctorUpdate } from "./api";

import "./clinic-settings.css";

type Details = Record<"name" | "phone" | "address_line" | "city" | "state" | "pincode" | "specialties", string>;

function detailsOf(clinic: Clinic): Details {
  return {
    name: clinic.name,
    phone: clinic.phone_e164 ?? "",
    address_line: clinic.address_line ?? "",
    city: clinic.city ?? "",
    state: clinic.state ?? "",
    pincode: clinic.pincode ?? "",
    specialties: clinic.specialties.join(", "),
  };
}

/** Only what changed, so the audit log names those fields and nothing else. */
export function changes(before: Details, after: Details): ClinicDetailsChange {
  const out: Record<string, string | string[]> = {};
  for (const key of ["name", "phone", "address_line", "city", "state", "pincode"] as const) {
    if (after[key].trim() !== before[key].trim()) out[key] = after[key].trim();
  }
  const specialties = parseSpecialties(after.specialties);
  if (specialties.join("\n") !== parseSpecialties(before.specialties).join("\n")) out.specialties = specialties;
  return out as ClinicDetailsChange;
}

/**
 * *Clinic* (issue #131; FR-ORG-01, FR-ORG-02; Q-C1..4): the owner's clinic details and doctors.
 * The details save only what changed; the timezone is shown but changed by MediEase (Q-C4). Each
 * doctor can be corrected or deactivated, and new doctors added; changing a registration number
 * or council needs MediEase's verification again (Q-C2, spec R47), and a doctor with upcoming
 * bookings is deactivated only once they are moved or cancelled (Q-C3). Owners only (CLINIC_MANAGE).
 */
export function ClinicSettingsPage() {
  const api = useClinicSettingsApi();
  const { endSession } = useSession();
  const [clinic, setClinic] = useState<Clinic | undefined>(undefined);
  const [doctors, setDoctors] = useState<readonly Doctor[] | undefined>(undefined);
  const [error, setError] = useState<unknown>(null);
  const [status, setStatus] = useState("");
  const [dialog, setDialog] = useState<{ readonly kind: "add" } | { readonly kind: "edit" | "deactivate"; readonly doctor: Doctor } | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([api.clinic(), api.doctors()]).then(
      ([c, d]) => {
        if (cancelled) return;
        setClinic(c);
        setDoctors(d);
      },
      (failure: unknown) => {
        if (!cancelled && !endSession(failure)) setError(failure);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [api, endSession]);

  function replaced(doctor: Doctor, message: string) {
    setDoctors((list) => {
      const rest = (list ?? []).filter((d) => d.id !== doctor.id);
      return [...rest, doctor].sort((a, b) => Number(b.is_active) - Number(a.is_active) || a.display_name.localeCompare(b.display_name));
    });
    setDialog(null);
    setStatus(message);
  }

  async function reactivate(doctor: Doctor) {
    setError(null);
    try {
      replaced(await api.updateDoctor(doctor.id, { is_active: true }), `${doctor.display_name} is active again.`);
    } catch (failure) {
      if (!endSession(failure)) setError(failure);
    }
  }

  if (clinic === undefined || doctors === undefined) {
    return error !== null ? <ErrorNotice error={error} /> : <p role="status">Loading the clinic…</p>;
  }
  const sorted = [...doctors].sort((a, b) => Number(b.is_active) - Number(a.is_active) || a.display_name.localeCompare(b.display_name));

  return (
    <section className="clinic-settings">
      <PageHeader title="Clinic" description="Your clinic's details as patients and prescriptions show them, and its doctors." />
      <p role="status" className="clinic-settings-status">
        {status}
      </p>
      {error !== null && <ErrorNotice error={error} />}

      <DetailsForm
        clinic={clinic}
        onSaved={(c) => {
          setClinic(c);
          setStatus("The clinic's details are saved.");
        }}
      />

      <div className="clinic-settings-card">
        <div className="clinic-settings-head">
          <h2 className="clinic-settings-title">Doctors</h2>
          <Button variant="primary" onClick={() => setDialog({ kind: "add" })} icon={<Plus className="size-4" />}>
            Add a doctor
          </Button>
        </div>
        {sorted.length === 0 ? (
          <p>No doctors yet. Add the first one.</p>
        ) : (
          <ul className="clinic-doctors" aria-label="Doctors">
            {sorted.map((d) => (
              <li key={d.id} className="clinic-doctor" data-inactive={d.is_active ? undefined : ""}>
                <div className="min-w-0">
                  <p className="clinic-doctor-name">
                    {d.display_name}
                    {!d.is_active && <StatusBadge tone="neutral">Inactive</StatusBadge>}
                    {d.is_active && d.verified_at == null && <StatusBadge tone="waiting">Waiting for MediEase&apos;s check</StatusBadge>}
                  </p>
                  <p className="clinic-doctor-meta">
                    {d.qualification}
                    {d.specialty !== null && ` · ${d.specialty}`}
                  </p>
                  <p className="clinic-doctor-meta">
                    Registration {d.registration_number}, {d.registration_council}
                  </p>
                </div>
                <div className="clinic-doctor-actions">
                  {d.is_active ? (
                    <>
                      <Button variant="secondary" size="sm" onClick={() => setDialog({ kind: "edit", doctor: d })}>
                        Edit{" "}<span className="sr-only">{d.display_name}</span>
                      </Button>
                      <Button variant="secondary" size="sm" onClick={() => setDialog({ kind: "deactivate", doctor: d })}>
                        Deactivate…{" "}<span className="sr-only">{d.display_name}</span>
                      </Button>
                    </>
                  ) : (
                    <Button variant="secondary" size="sm" onClick={() => void reactivate(d)}>
                      Reactivate{" "}<span className="sr-only">{d.display_name}</span>
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {dialog?.kind === "add" && <DoctorDialog onClose={() => setDialog(null)} onSaved={(d) => replaced(d, `${d.display_name} added.`)} />}
      {dialog?.kind === "edit" && (
        <DoctorDialog doctor={dialog.doctor} onClose={() => setDialog(null)} onSaved={(d) => replaced(d, `${d.display_name}'s details are saved.`)} />
      )}
      {dialog?.kind === "deactivate" && (
        <DeactivateDoctorDialog doctor={dialog.doctor} onClose={() => setDialog(null)} onDone={(d) => replaced(d, `${d.display_name} is deactivated.`)} />
      )}
    </section>
  );
}

function DetailsForm({ clinic, onSaved }: { clinic: Clinic; onSaved: (clinic: Clinic) => void }) {
  const api = useClinicSettingsApi();
  const { endSession } = useSession();
  const [values, setValues] = useState<Details>(() => detailsOf(clinic));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [nameError, setNameError] = useState<string | undefined>(undefined);
  const before = detailsOf(clinic);
  const pending = changes(before, values);
  const changed = Object.keys(pending).length > 0;
  const set = (key: keyof Details) => (value: string) => setValues((v) => ({ ...v, [key]: value }));

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving || !changed) return;
    if (values.name.trim() === "") {
      setNameError("Enter the clinic's name.");
      return;
    }
    setNameError(undefined);
    setSaving(true);
    setError(null);
    try {
      const saved = await api.saveClinic(pending);
      setValues(detailsOf(saved));
      onSaved(saved);
    } catch (failure) {
      if (!endSession(failure)) setError(failure);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="clinic-settings-card" onSubmit={(event) => void submit(event)} noValidate aria-labelledby="clinic-details-title">
      <h2 id="clinic-details-title" className="clinic-settings-title">
        Details
      </h2>
      <div className="clinic-settings-grid">
        <TextField id="clinic-name" label="Clinic name" required value={values.name} onChange={set("name")} error={nameError} maxLength={200} />
        <TextField id="clinic-phone" label="Phone" type="tel" inputMode="tel" autoComplete="tel" value={values.phone} onChange={set("phone")} hint="With the country code, for example +91 98765 43210." />
        <div className="clinic-settings-wide">
          <TextField id="clinic-address" label="Address" value={values.address_line} onChange={set("address_line")} maxLength={300} />
        </div>
        <TextField id="clinic-city" label="City" value={values.city} onChange={set("city")} maxLength={100} />
        <TextField id="clinic-state" label="State" value={values.state} onChange={set("state")} maxLength={100} />
        <TextField id="clinic-pincode" label="Pincode" inputMode="numeric" value={values.pincode} onChange={set("pincode")} maxLength={6} />
        <div className="clinic-settings-wide">
          <TextField id="clinic-specialties" label="Specialties" value={values.specialties} onChange={set("specialties")} hint="Separated by commas, for example General medicine, Paediatrics." />
        </div>
      </div>
      <p className="clinic-settings-note">
        Timezone: <strong>{clinic.timezone}</strong>. Schedules and reminders follow it; ask MediEase to change it.
      </p>
      {error !== null && <ErrorNotice error={error} />}
      <div>
        <Button variant="primary" type="submit" disabled={saving || !changed}>
          {saving ? "Saving…" : "Save details"}
        </Button>
      </div>
    </form>
  );
}

type DoctorValues = Record<"display_name" | "qualification" | "registration_number" | "registration_council" | "specialty", string>;

const DOCTOR_FIELDS = [
  { key: "display_name", label: "Name as printed", required: true, max: 200, hint: "For example Dr. A. Sample." },
  { key: "qualification", label: "Qualification", required: true, max: 200, hint: "For example MBBS, MD." },
  { key: "registration_number", label: "Registration number", required: true, max: 50, hint: undefined },
  { key: "registration_council", label: "Registration council", required: true, max: 200, hint: "For example Karnataka Medical Council." },
  { key: "specialty", label: "Specialty", required: false, max: 100, hint: undefined },
] as const;

function DoctorDialog({ doctor, onClose, onSaved }: { doctor?: Doctor; onClose: () => void; onSaved: (doctor: Doctor) => void }) {
  const api = useClinicSettingsApi();
  const { endSession } = useSession();
  const initial: DoctorValues = {
    display_name: doctor?.display_name ?? "",
    qualification: doctor?.qualification ?? "",
    registration_number: doctor?.registration_number ?? "",
    registration_council: doctor?.registration_council ?? "",
    specialty: doctor?.specialty ?? "",
  };
  const [values, setValues] = useState<DoctorValues>(initial);
  const [tried, setTried] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const missing = DOCTOR_FIELDS.filter((f) => f.required && values[f.key].trim() === "").map((f) => f.key);
  const registrationChanged =
    doctor !== undefined && (values.registration_number.trim() !== doctor.registration_number || values.registration_council.trim() !== doctor.registration_council);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setTried(true);
    if (saving || missing.length > 0) return;
    setSaving(true);
    setError(null);
    try {
      if (doctor === undefined) {
        const specialty = values.specialty.trim();
        onSaved(
          await api.addDoctor({
            display_name: values.display_name.trim(),
            qualification: values.qualification.trim(),
            registration_number: values.registration_number.trim(),
            registration_council: values.registration_council.trim(),
            ...(specialty === "" ? {} : { specialty }),
          }),
        );
      } else {
        const change: Record<string, string> = {};
        for (const f of DOCTOR_FIELDS) {
          const now = values[f.key].trim();
          if (now !== initial[f.key].trim() && !(f.key === "specialty" && now === "")) change[f.key] = now;
        }
        onSaved(Object.keys(change).length === 0 ? doctor : await api.updateDoctor(doctor.id, change as DoctorUpdate));
      }
    } catch (failure) {
      if (!endSession(failure)) setError(failure);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog title={doctor === undefined ? "Add a doctor" : `Edit ${doctor.display_name}`} onClose={onClose}>
      <form className="space-y-4" onSubmit={(event) => void submit(event)} noValidate>
        {DOCTOR_FIELDS.map((f) => (
          <TextField
            key={f.key}
            id={`doctor-${f.key}`}
            label={f.label}
            required={f.required}
            maxLength={f.max}
            value={values[f.key]}
            onChange={(value) => setValues((v) => ({ ...v, [f.key]: value }))}
            {...(f.hint === undefined ? {} : { hint: f.hint })}
            error={tried && missing.includes(f.key) ? `Enter the ${f.label.toLowerCase()}.` : undefined}
          />
        ))}
        {doctor === undefined ? (
          <p className="clinic-settings-note">MediEase checks the registration before the doctor shows in the directory.</p>
        ) : (
          registrationChanged && (
            <p className="clinic-settings-note" role="note">
              A new registration number or council is checked by MediEase again; until then the doctor is hidden from the directory.
            </p>
          )
        )}
        {error !== null && <ErrorNotice error={error} />}
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" type="submit" disabled={saving}>
            {saving ? "Saving…" : doctor === undefined ? "Add the doctor" : "Save the doctor"}
          </Button>
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function DeactivateDoctorDialog({ doctor, onClose, onDone }: { doctor: Doctor; onClose: () => void; onDone: (doctor: Doctor) => void }) {
  const api = useClinicSettingsApi();
  const { endSession } = useSession();
  const [saving, setSaving] = useState(false);
  const [blocked, setBlocked] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);

  async function confirm() {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      onDone(await api.updateDoctor(doctor.id, { is_active: false }));
    } catch (failure) {
      if (failure instanceof ApiError && failure.code === "CLN_DOCTOR_HAS_BOOKINGS") setBlocked(failure.message);
      else if (!endSession(failure)) setError(failure);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog title={`Deactivate ${doctor.display_name}?`} onClose={onClose}>
      <p>Patients can no longer book with them and they leave the directory. Their visits and prescriptions stay, and you can reactivate them later.</p>
      {blocked !== null && (
        <p role="alert" className="clinic-settings-blocked">
          {blocked}
        </p>
      )}
      {error !== null && <ErrorNotice error={error} />}
      <div className="flex flex-wrap gap-2">
        <Button variant="danger" disabled={saving || blocked !== null} onClick={() => void confirm()}>
          {saving ? "Deactivating…" : "Deactivate"}
        </Button>
        <Button variant="secondary" onClick={onClose}>
          {blocked === null ? "Cancel" : "Close"}
        </Button>
      </div>
    </Dialog>
  );
}
