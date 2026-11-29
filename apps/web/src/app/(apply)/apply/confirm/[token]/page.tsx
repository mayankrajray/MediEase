import type { Metadata } from "next";

import { ApplyHeader } from "@/features/apply/ApplyHeader";
import { ConfirmApplication } from "@/features/apply/ConfirmApplication";

export const metadata: Metadata = {
  title: "Confirm your application · MediEase",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

/** The confirmation link of an application (M6c-P1; spec clinic-onboarding R11, R12). */
export default async function ConfirmApplicationPage({ params }: Readonly<{ params: Promise<{ token: string }> }>) {
  const { token } = await params;
  return (
    <>
      <ApplyHeader />
      <div className="mx-auto my-auto w-full max-w-[580px] px-4 py-8 sm:py-12">
        <div className="rounded-2xl border border-slate-200/90 bg-white shadow-xs">
          <ConfirmApplication token={token} />
        </div>
      </div>
    </>
  );
}
