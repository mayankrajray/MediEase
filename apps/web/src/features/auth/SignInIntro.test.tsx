import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { PATIENT_SIGN_IN_PATH, STAFF_SIGN_IN_PATH } from "@/lib/auth/sign-in-paths";

import { SignInIntro, STAFF_INTRO } from "./SignInIntro";

describe("the sign-in switch (M10-P3, issue #104)", () => {
  it("links the two tabs and marks the chosen one", () => {
    render(<SignInIntro role="staff" words={STAFF_INTRO} />);
    const tabs = within(screen.getByRole("navigation", { name: "Account type" }));

    expect(tabs.getByRole("link", { name: "Clinic staff" })).toHaveAttribute("href", STAFF_SIGN_IN_PATH);
    expect(tabs.getByRole("link", { name: "Clinic staff" })).toHaveAttribute("aria-current", "page");
    expect(tabs.getByRole("link", { name: "Patient" })).toHaveAttribute("href", "/sign-in?role=patient");
    expect(tabs.getByRole("link", { name: "Patient" })).not.toHaveAttribute("aria-current");
    expect(screen.getByText("For clinic staff · Owner, Doctor, Front desk & Ops")).toBeInTheDocument();
  });

  it("marks the patient tab on the patient page", () => {
    render(<SignInIntro role="patient" words={{ ...STAFF_INTRO, forWhom: "Your appointments" }} />);

    expect(screen.getByRole("link", { name: "Patient" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Patient" })).toHaveAttribute("href", PATIENT_SIGN_IN_PATH);
  });
});
