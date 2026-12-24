import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { Landing } from "./Landing";

afterEach(() => {
  delete window.__meAnalytics;
});

describe("the landing page (M6c-P8, FR-LND-01..03)", () => {
  it("offers the clinic path and the patient path, with pricing and the emergency notice", () => {
    render(<Landing language="en" />);
    expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: "Apply to join MediEase" })[0]).toHaveAttribute("href", "/apply");
    expect(screen.getAllByRole("link", { name: "Find a doctor" })[0]).toHaveAttribute("href", "/find");
    expect(screen.getByRole("link", { name: /Sign in to the patient app/ })).toHaveAttribute("href", "/sign-in?role=patient");
    const pricing = screen.getByRole("region", { name: "Pricing" });
    expect(within(pricing).getByRole("radio", { name: "Monthly" })).toBeChecked();
    expect(within(pricing).getByRole("radio", { name: "Yearly" })).toBeInTheDocument();
    expect(within(pricing).getByText("₹2,000")).toBeInTheDocument();
    expect(within(pricing).getByText("₹22,000")).toBeInTheDocument();
    expect(within(pricing).getAllByText("GST included")).toHaveLength(3);
    expect(within(pricing).getAllByText("14-day free trial")).toHaveLength(3);
    expect(screen.getByText(/about 5 minutes/)).toBeInTheDocument();
    expect(screen.getByRole("note")).toHaveTextContent(/not for emergencies/);
  });

  it("M7c-P7: one primary action above the fold, how joining works, and the tagline at full colour without motion", () => {
    render(<Landing language="en" />);
    const hero = screen.getByRole("region", { name: /Your clinic, organised/ });
    // #82: the square full stops are drawing only; the heading still reads exactly as written.
    expect(screen.getByRole("heading", { level: 1 })).toHaveAccessibleName("Your clinic, organised. Your patients, informed.");
    expect(within(hero).getAllByRole("link").map((l) => l.textContent)).toEqual(["Apply to join MediEase", "Find a doctor→"]);
    // #80, #82: the hero is the headline and the actions only; the queue screen drawing was removed,
    // and the description moved down to introduce "Why clinics move to MediEase".
    expect(screen.queryByRole("img", { name: /example of the MediEase queue screen/ })).toBeNull();
    expect(within(hero).queryByText(/MediEase runs appointments/)).toBeNull();
    const problem = screen.getByRole("region", { name: "Why clinics move to MediEase" });
    expect(within(problem).getByText(/MediEase runs appointments, the waiting queue/)).toBeInTheDocument();
    const steps = within(screen.getByRole("region", { name: "How joining works" })).getAllByRole("listitem");
    expect(steps).toHaveLength(3);
    // Without IntersectionObserver (jsdom) the motion never starts, so nothing is hidden or muted.
    expect(document.querySelector('[data-reveal="pending"], [data-word="muted"]')).toBeNull();
    expect(screen.getByRole("navigation", { name: "MediEase" })).toBeInTheDocument();
    expect(screen.getByRole("contentinfo")).toHaveTextContent("Made for small clinics in India");
  });

  it("records PII-free events: the view and the call to action used", () => {
    render(<Landing language="hi" />);
    fireEvent.click(screen.getAllByRole("link", { name: "डॉक्टर खोजें" })[0] as HTMLElement);
    expect(window.__meAnalytics).toEqual([
      { event: "landing_viewed", lang: "hi" },
      { event: "landing_cta_clicked", cta: "find", lang: "hi" },
    ]);
    expect(screen.getAllByRole("link", { name: "डॉक्टर खोजें" })[0]).toHaveAttribute("href", "/find?lang=hi");
  });
});
