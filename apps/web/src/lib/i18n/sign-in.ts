import type { PortalLanguage } from "./portal";

/**
 * M10-P3 (issue #104): the words of the one sign-in page's patient tab and its Forgot password
 * dialog (mediease_unified_signin_redesign.html). In a module of their own, not in `portalStrings`,
 * which every portal page loads: there they pushed `/portal/account` and the booking request page
 * past 200 KB (NFR-02, CI 24 Dec 2026). The staff tab is English (developer, 24 Dec 2026).
 */
export interface SignInTabWords {
  readonly emailPlaceholder: string;
  readonly passwordPlaceholder: string;
  readonly google: string;
  readonly switchLabel: string;
  readonly staffTab: string;
  readonly patientTab: string;
}

export interface ForgotDialogWords {
  readonly title: string;
  /** The line under the title for this tab's kind of account. */
  readonly help: string;
  readonly emailAddress: string;
  readonly send: string;
  readonly sending: string;
  readonly sent: string;
  readonly cancel: string;
  readonly close: string;
}

const TAB_EN: SignInTabWords = {
  emailPlaceholder: "you@example.com",
  passwordPlaceholder: "Enter your password",
  google: "Continue with Google",
  switchLabel: "Account type",
  staffTab: "Clinic staff",
  patientTab: "Patient",
};

const TAB_HI: SignInTabWords = {
  emailPlaceholder: "you@example.com",
  passwordPlaceholder: "अपना पासवर्ड दर्ज करें",
  google: "Google से जारी रखें",
  switchLabel: "खाते का प्रकार",
  staffTab: "क्लिनिक स्टाफ",
  patientTab: "मरीज़",
};

const SENT_EN =
  "If an account uses that email, we have sent it a link to choose a new password. The link works once and lasts 30 minutes. Check your spam folder if it does not arrive.";

/** The staff tab's dialog. */
export const STAFF_FORGOT_DIALOG: ForgotDialogWords = {
  title: "Reset password",
  help: "Enter your clinic email to receive a reset link.",
  emailAddress: "Email address",
  send: "Send reset link",
  sending: "Sending…",
  sent: SENT_EN,
  cancel: "Cancel",
  close: "Close",
};

const PATIENT_FORGOT_EN: ForgotDialogWords = {
  ...STAFF_FORGOT_DIALOG,
  help: "Enter your health account email to reset your password.",
};

const PATIENT_FORGOT_HI: ForgotDialogWords = {
  title: "पासवर्ड रीसेट करें",
  help: "पासवर्ड बदलने के लिए अपने हेल्थ खाते का ईमेल लिखें।",
  emailAddress: "ईमेल पता",
  send: "रीसेट लिंक भेजें",
  sending: "भेज रहे हैं…",
  sent: "अगर किसी खाते में यह ईमेल है, तो हमने उस पर नया पासवर्ड चुनने का लिंक भेज दिया है। लिंक एक बार और 30 मिनट तक काम करेगा। न मिले तो स्पैम फ़ोल्डर देखें।",
  cancel: "रद्द करें",
  close: "बंद करें",
};

export function signInTabWords(language: PortalLanguage): SignInTabWords {
  return language === "hi" ? TAB_HI : TAB_EN;
}

/** The patient tab's dialog, in the page's language. */
export function patientForgotDialog(language: PortalLanguage): ForgotDialogWords {
  return language === "hi" ? PATIENT_FORGOT_HI : PATIENT_FORGOT_EN;
}
