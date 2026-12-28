"use client";

/**
 * The owner's clinic details and doctors (issue #131; FR-ORG-01, FR-ORG-02). `PATCH /clinic`
 * changes only the fields sent; doctors are added, corrected and (de)activated on
 * `/clinic/doctors`. Every call names the active clinic when the person has several.
 */

import { useMemo } from "react";

import { useSession } from "@/features/auth/SessionProvider";
import type { RequestOptions } from "@/lib/api/client";
import type { components } from "@/lib/api/schema";
import { sessionGet, sessionPatch, sessionPost } from "@/lib/auth/refresh";

export type Clinic = components["schemas"]["Clinic"];
export type Doctor = components["schemas"]["Doctor"];
export type NewDoctor = components["schemas"]["NewDoctor"];
export type DoctorUpdate = components["schemas"]["DoctorUpdate"];

export interface ClinicDetailsChange {
  readonly name?: string;
  readonly phone?: string;
  readonly address_line?: string;
  readonly city?: string;
  readonly state?: string;
  readonly pincode?: string;
  readonly specialties?: string[];
}

export interface ClinicSettingsApi {
  readonly clinic: () => Promise<Clinic>;
  readonly saveClinic: (change: ClinicDetailsChange) => Promise<Clinic>;
  readonly doctors: () => Promise<readonly Doctor[]>;
  readonly addDoctor: (doctor: NewDoctor) => Promise<Doctor>;
  readonly updateDoctor: (doctorId: string, change: DoctorUpdate) => Promise<Doctor>;
}

export function useClinicSettingsApi(): ClinicSettingsApi {
  const { clinic } = useSession();
  const clinicId = clinic.kind === "active" && clinic.sendClinicHeader ? clinic.membership.clinic_id : undefined;
  return useMemo(() => {
    const base: RequestOptions = clinicId === undefined ? {} : { clinicId };
    const doctor = (id: string): RequestOptions => ({ ...base, pathParams: { doctor_id: id } });
    return {
      clinic: async () => (await sessionGet("/api/v1/clinic", base)).data,
      saveClinic: async (change) => (await sessionPatch("/api/v1/clinic", change, base)).data,
      doctors: async () => (await sessionGet("/api/v1/clinic/doctors", base)).data.items,
      addDoctor: async (body) => (await sessionPost("/api/v1/clinic/doctors", body, base)).data,
      updateDoctor: async (id, change) => (await sessionPatch("/api/v1/clinic/doctors/{doctor_id}", change, doctor(id))).data,
    };
  }, [clinicId]);
}

/** "General medicine, Paediatrics" → ["General medicine", "Paediatrics"]: trimmed, no blanks or repeats. */
export function parseSpecialties(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of text.split(",")) {
    const value = part.trim();
    if (value !== "" && !seen.has(value.toLowerCase())) {
      seen.add(value.toLowerCase());
      out.push(value);
    }
  }
  return out;
}
