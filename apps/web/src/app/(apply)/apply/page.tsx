import type { Metadata } from "next";

import { ApplyForm } from "@/features/apply/ApplyForm";

export const metadata: Metadata = {
  title: "Apply to join · MediEase",
  robots: { index: false, follow: false },
};

type Search = Record<string, string | string[] | undefined>;

/**
 * Applying to join MediEase (M6c-P1; FR-ONB-01, spec clinic-onboarding R1-R8, R23). The form is
 * English (D2), but the way back home keeps the landing page's language: the Hindi landing page
 * links here with `?lang=hi`, and anything else goes back to English, so the patient app's
 * language cookie never switches it.
 */
export default async function ApplyPage({ searchParams }: Readonly<{ searchParams: Promise<Search> }>) {
  const lang = (await searchParams).lang;
  const hindi = (Array.isArray(lang) ? lang[0] : lang) === "hi";
  return <ApplyForm homeHref={hindi ? "/?lang=hi" : "/?lang=en"} />;
}
