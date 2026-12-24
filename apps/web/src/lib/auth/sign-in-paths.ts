/**
 * M10-P3 (issue #104): the one sign-in page's two tabs (developer, 24 Dec 2026: one address,
 * `?role=patient` for patients). `/portal/sign-in` still works: src/proxy.ts forwards it here.
 */
export const STAFF_SIGN_IN_PATH = "/sign-in";
export const PATIENT_SIGN_IN_PATH = "/sign-in?role=patient";

/** The patient tab with more of the query (`next`, `reason`); `role` always comes first. */
export function patientSignInHref(query: Readonly<Record<string, string>> = {}): string {
  const params = new URLSearchParams({ role: "patient", ...query });
  params.set("role", "patient");
  return `${STAFF_SIGN_IN_PATH}?${params.toString()}`;
}
