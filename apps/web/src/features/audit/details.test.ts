import { describe, expect, it } from "vitest";

import { detailsText, type AuditNames } from "./details";

const DOCTOR = "01a1c664-a9cd-721b-bc87-8ff4b79d4e60";
const MEMBER = "01a2b2ce-0f6e-75e4-8b49-5f3efdeddef6";
const names: AuditNames = {
  doctors: new Map([[DOCTOR, "Dr. Sample Doctor"]]),
  members: new Map([[MEMBER, "Team Desk"]]),
};
const none: AuditNames = { doctors: new Map(), members: new Map() };

describe("the audit log's details in words (M10-P5c)", () => {
  it("an invitation: who, the role and how it was sent; no IDs", () => {
    const metadata = { delivery: "email", role: "FRONT_DESK", target_user_id: MEMBER };
    expect(detailsText(metadata, names)).toBe("Team Desk · Sent by email · Role: Front desk");
  });

  it("a queue move: the doctor and the status change", () => {
    const metadata = { doctor_id: DOCTOR, from: "BOOKED", session_id: "01a2b2c0-509b-7377-8b2b-877d4b254f1c", to: "ARRIVED" };
    expect(detailsText(metadata, names)).toBe("Dr. Sample Doctor · Booked → Arrived");
  });

  it("a booking: the doctor, the mode, how it was booked and the token; no patient or session ID", () => {
    const metadata = {
      doctor_id: DOCTOR,
      mode: "TOKENS",
      patient_id: "01a2b2c0-519f-7766-b805-12d9feec1bfd",
      session_id: "01a2b2c0-509b-7377-8b2b-877d4b254f1c",
      source: "FRONT_DESK",
      token_number: "1",
    };
    expect(detailsText(metadata, names)).toBe("Dr. Sample Doctor · Tokens · Booked by the front desk · Token 1");
  });

  it("an enum becomes words; a name no longer known is left out, never shown as an ID", () => {
    expect(detailsText({ cancel_reason: "PATIENT_REQUEST" }, names)).toBe("Cancel reason: Patient request");
    // A cancellation keeps only where it came from.
    expect(detailsText({ cancel_reason: "PATIENT_REQUEST", from_status: "BOOKED" }, names)).toBe("Cancel reason: Patient request · Was booked");
    expect(detailsText({ doctor_id: DOCTOR, patient_id: "x-id" }, none)).toBe("–");
  });
});
