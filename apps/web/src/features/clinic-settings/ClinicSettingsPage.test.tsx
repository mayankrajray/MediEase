import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CLINIC_A, membership, person } from "@/features/auth/testing";
import { renderInWorkspace, workspaceRoutes } from "@/features/patients/testing";
import { resetRefreshState } from "@/lib/auth/refresh";
import { apiError, json, mockApi, type Recorded } from "@/test/api";

import { parseSpecialties } from "./api";
import { ClinicSettingsPage, changes } from "./ClinicSettingsPage";

vi.mock("next/navigation", async () => (await import("@/test/navigation")).nextNavigationMock);

beforeEach(() => {
  resetRefreshState();
  document.cookie = "me_csrf=csrf-token; path=/";
});
afterEach(() => {
  document.cookie = "me_csrf=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT";
  vi.unstubAllGlobals();
});

const owner = membership(CLINIC_A, "Alpha Clinic", "OWNER", {
  permissions: ["CLINIC_VIEW", "CLINIC_MANAGE", "STAFF_MANAGE", "DOCTORS_VIEW"],
});

const CLINIC = {
  id: CLINIC_A,
  name: "Alpha Clinic",
  slug: "alpha",
  timezone: "Asia/Kolkata",
  status: "ACTIVE",
  specialties: ["General medicine"],
  phone_e164: "+919000000001",
  address_line: "1 Sample Road",
  city: "Sample City",
  state: "Karnataka",
  pincode: "560001",
  patient_code_prefix: "SC",
  booking_mode: "TOKENS",
  rx_paper_size: "A4",
  reminder_evening_before: true,
  reminder_hours_before: 2,
  request_hold_minutes: 120,
  request_requires_age_sex: false,
  verified_at: null,
  verification_source: null,
  listed: false,
  search_indexing: false,
};

function doctor(id: string, name: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    user_id: null,
    display_name: name,
    qualification: "MBBS",
    registration_number: `REG-${id}`,
    registration_council: "Sample Medical Council",
    specialty: null,
    is_active: true,
    verified_at: "2026-12-01T05:00:00Z",
    verification_source: "OPS_CHECK",
    visible: true,
    ...overrides,
  };
}

function routes(extra: Record<string, (call: Recorded) => Response> = {}) {
  return mockApi({
    ...workspaceRoutes,
    "GET /api/v1/me": () => json(200, person([owner])),
    "GET /api/v1/clinic": () => json(200, CLINIC),
    "GET /api/v1/clinic/doctors": () => json(200, { items: [doctor("d1", "Dr. Asha Sample"), doctor("d2", "Dr. Old Sample", { is_active: false })] }),
    ...extra,
  });
}

describe("the owner's Clinic page (issue #131, FR-ORG-01, FR-ORG-02)", () => {
  it("sends only what changed, and specialties as a clean list", () => {
    expect(parseSpecialties(" General medicine, ,Paediatrics, general medicine ")).toEqual(["General medicine", "Paediatrics"]);
    const before = { name: "A", phone: "", address_line: "", city: "X", state: "", pincode: "", specialties: "One" };
    expect(changes(before, { ...before, city: " Y " })).toEqual({ city: "Y" });
    expect(changes(before, { ...before, specialties: "One, Two" })).toEqual({ specialties: ["One", "Two"] });
    expect(changes(before, { ...before, specialties: " One ," })).toEqual({});
  });

  it("saves the clinic's details; the timezone is shown, not edited", async () => {
    const api = routes({
      "PATCH /api/v1/clinic": (call) => json(200, { ...CLINIC, ...(call.body as object) }),
    });
    renderInWorkspace(<ClinicSettingsPage />);
    const form = (await screen.findByRole("heading", { name: "Details" }, { timeout: 5000 })).closest("form") as HTMLElement;
    const save = within(form).getByRole("button", { name: "Save details" });
    expect(save).toBeDisabled();
    expect(within(form).getByText("Asia/Kolkata")).toBeInTheDocument();
    expect(within(form).queryByLabelText(/Timezone/)).not.toBeInTheDocument();
    fireEvent.change(within(form).getByLabelText(/^City/), { target: { value: "New Sample City" } });
    fireEvent.change(within(form).getByLabelText(/^Specialties/), { target: { value: "General medicine, Paediatrics" } });
    fireEvent.click(save);
    await waitFor(() =>
      expect(api.calls.find((c) => c.method === "PATCH")?.body).toEqual({ city: "New Sample City", specialties: ["General medicine", "Paediatrics"] }),
    );
    expect(await screen.findByText("The clinic's details are saved.")).toBeInTheDocument();
  }, 15_000);

  it("adds a doctor with every printed detail", async () => {
    let body: unknown = null;
    routes({
      "POST /api/v1/clinic/doctors": (call) => {
        body = call.body;
        return json(201, doctor("d3", "Dr. New Sample", { verified_at: null, verification_source: null, visible: false }));
      },
    });
    renderInWorkspace(<ClinicSettingsPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Add a doctor" }, { timeout: 5000 }));
    const dialog = await screen.findByRole("dialog", { name: "Add a doctor" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Add the doctor" }));
    expect(within(dialog).getByText("Enter the registration number.")).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText(/^Name as printed/), { target: { value: "Dr. New Sample" } });
    fireEvent.change(within(dialog).getByLabelText(/^Qualification/), { target: { value: "MBBS, MD" } });
    fireEvent.change(within(dialog).getByLabelText(/^Registration number/), { target: { value: "KMC-12345" } });
    fireEvent.change(within(dialog).getByLabelText(/^Registration council/), { target: { value: "Karnataka Medical Council" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Add the doctor" }));
    await waitFor(() =>
      expect(body).toEqual({
        display_name: "Dr. New Sample",
        qualification: "MBBS, MD",
        registration_number: "KMC-12345",
        registration_council: "Karnataka Medical Council",
      }),
    );
    expect(await screen.findByText("Dr. New Sample added.")).toBeInTheDocument();
    const list = screen.getByRole("list", { name: "Doctors" });
    expect(within(list).getByText(/Waiting for MediEase's check/)).toBeInTheDocument();
  }, 15_000);

  it("Q-C2: editing the registration says MediEase checks it again, and sends only the change", async () => {
    let body: unknown = null;
    routes({
      "PATCH /api/v1/clinic/doctors/d1": (call) => {
        body = call.body;
        return json(200, doctor("d1", "Dr. Asha Sample", { registration_number: "REG-NEW", verified_at: null }));
      },
    });
    renderInWorkspace(<ClinicSettingsPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Edit Dr. Asha Sample" }, { timeout: 5000 }));
    const dialog = await screen.findByRole("dialog", { name: "Edit Dr. Asha Sample" });
    expect(within(dialog).queryByRole("note")).not.toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText(/^Registration number/), { target: { value: "REG-NEW" } });
    expect(within(dialog).getByRole("note")).toHaveTextContent("checked by MediEase again");
    fireEvent.click(within(dialog).getByRole("button", { name: "Save the doctor" }));
    await waitFor(() => expect(body).toEqual({ registration_number: "REG-NEW" }));
    expect(await screen.findByText("Dr. Asha Sample's details are saved.")).toBeInTheDocument();
  }, 15_000);

  it("Q-C3: a doctor with upcoming bookings is not deactivated, and says what to do", async () => {
    routes({
      "PATCH /api/v1/clinic/doctors/d1": () =>
        apiError(
          409,
          "CLN_DOCTOR_HAS_BOOKINGS",
          "This doctor has 2 upcoming bookings. Add leave for the doctor in Schedule, move or cancel the bookings in Bookings to move, then deactivate.",
          {},
          { count: "2" },
        ),
    });
    renderInWorkspace(<ClinicSettingsPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Deactivate… Dr. Asha Sample" }, { timeout: 5000 }));
    const dialog = await screen.findByRole("dialog", { name: "Deactivate Dr. Asha Sample?" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Deactivate" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("This doctor has 2 upcoming bookings");
    expect(within(dialog).getByRole("button", { name: "Deactivate" })).toBeDisabled();
  }, 15_000);

  it("an inactive doctor can be reactivated", async () => {
    const api = routes({
      "PATCH /api/v1/clinic/doctors/d2": () => json(200, doctor("d2", "Dr. Old Sample")),
    });
    renderInWorkspace(<ClinicSettingsPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Reactivate Dr. Old Sample" }, { timeout: 5000 }));
    await waitFor(() => expect(api.calls.find((c) => c.method === "PATCH")?.body).toEqual({ is_active: true }));
    expect(await screen.findByText("Dr. Old Sample is active again.")).toBeInTheDocument();
  }, 15_000);
});
