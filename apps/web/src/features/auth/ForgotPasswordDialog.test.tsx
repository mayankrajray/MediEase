import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { PortalSignInForm } from "@/features/portal/PortalSignInForm";
import { mockApi, noContent } from "@/test/api";
import { resetNavigation } from "@/test/navigation";

import { SignInForm } from "./SignInForm";

vi.mock("next/navigation", async () => (await import("@/test/navigation")).nextNavigationMock);

beforeEach(() => {
  resetNavigation();
});

async function openDialog(name: string) {
  const link = screen.getByRole("link", { name });
  fireEvent.click(link);
  return screen.findByRole("dialog");
}

describe("the sign-in page's Forgot password dialog (M10-P3, FR-AUTH-05)", () => {
  it("staff: opens over the page with the typed email, and asks the staff endpoint for a link", async () => {
    const api = mockApi({ "POST /api/v1/auth/password-reset": () => noContent() });
    render(<SignInForm next="/today" />);
    fireEvent.change(screen.getByLabelText("Email or phone number"), { target: { value: "desk@clinic.example" } });

    const link = screen.getByRole("link", { name: "Forgot password?" });
    expect(link).toHaveAttribute("href", "/forgot-password");
    const dialog = await openDialog("Forgot password?");
    expect(dialog).toHaveAccessibleName("Reset password");
    expect(dialog).toHaveAccessibleDescription("Enter your clinic email to receive a reset link.");
    expect(screen.getByLabelText("Email address")).toHaveValue("desk@clinic.example");

    fireEvent.click(screen.getByRole("button", { name: "Send reset link" }));
    expect(await screen.findByRole("status")).toHaveTextContent("If an account uses that email");
    expect(api.calls).toHaveLength(1);
    expect(api.calls[0]?.body).toEqual({ email: "desk@clinic.example" });
  });

  it("does not fill in a phone number, and checks the address before sending", async () => {
    const api = mockApi({});
    render(<SignInForm next="/today" />);
    fireEvent.change(screen.getByLabelText("Email or phone number"), { target: { value: "+919800000000" } });

    await openDialog("Forgot password?");
    expect(screen.getByLabelText("Email address")).toHaveValue("");
    fireEvent.click(screen.getByRole("button", { name: "Send reset link" }));
    expect(await screen.findByText(/Enter your email address\./)).toBeInTheDocument();
    expect(screen.getByLabelText("Email address")).toHaveAttribute("aria-invalid", "true");
    expect(api.calls).toHaveLength(0);
  });

  it("Cancel and Escape close it without sending", async () => {
    const api = mockApi({});
    render(<SignInForm next="/today" />);

    await openDialog("Forgot password?");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    const dialog = await openDialog("Forgot password?");
    fireEvent(dialog, new Event("cancel", { cancelable: true }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(api.calls).toHaveLength(0);
  });

  it("patient: asks the portal's endpoint, in Hindi", async () => {
    const api = mockApi({ "POST /api/v1/portal/auth/password-reset": () => noContent() });
    render(<PortalSignInForm next="/portal" language="hi" />);
    fireEvent.change(screen.getByLabelText("ईमेल"), { target: { value: "asha.patient@example.test" } });

    const dialog = await openDialog("पासवर्ड भूल गए?");
    expect(dialog).toHaveAccessibleName("पासवर्ड रीसेट करें");
    fireEvent.click(screen.getByRole("button", { name: "रीसेट लिंक भेजें" }));

    await waitFor(() => expect(api.calls).toHaveLength(1));
    expect(api.calls[0]?.body).toEqual({ email: "asha.patient@example.test" });
  });
});
