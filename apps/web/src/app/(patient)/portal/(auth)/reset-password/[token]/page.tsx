import type { Metadata } from "next";
import { cookies } from "next/headers";

import { ResetPasswordForm } from "@/features/auth/ResetPasswordForm";
import { PATIENT_SIGN_IN_PATH } from "@/lib/auth/sign-in-paths";
import { PORTAL_LANGUAGE_COOKIE, formWords, parsePortalLanguage, resetWords } from "@/lib/i18n/portal";

export const metadata: Metadata = {
  title: "Choose a new password · MediEase for patients",
  referrer: "no-referrer",
};

/** In the signed-out pages' language (`me_pt_lang`, M6b-P2 spec R21). */
export default async function PortalResetPasswordPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const language = parsePortalLanguage((await cookies()).get(PORTAL_LANGUAGE_COOKIE)?.value);
  return (
    <ResetPasswordForm
      kind="patient"
      token={token}
      signInPath={PATIENT_SIGN_IN_PATH}
      forgotPath="/portal/forgot-password"
      words={resetWords(language)}
      form={formWords(language)}
    />
  );
}