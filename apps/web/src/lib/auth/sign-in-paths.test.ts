import { describe, expect, it } from "vitest";

import { PORTAL_SIGN_IN_PATH } from "./portal-session";
import { PATIENT_SIGN_IN_PATH, patientSignInHref } from "./sign-in-paths";

describe("the patient tab's address (M10-P3)", () => {
  it("is the same in the portal's session module and the sign-in links", () => {
    expect(PORTAL_SIGN_IN_PATH).toBe(PATIENT_SIGN_IN_PATH);
  });

  it("puts role first and keeps the rest of the query", () => {
    expect(patientSignInHref({ next: "/portal/book", reason: "session_ended" })).toBe(
      "/sign-in?role=patient&next=%2Fportal%2Fbook&reason=session_ended",
    );
    expect(patientSignInHref({ role: "staff" })).toBe("/sign-in?role=patient");
  });
});