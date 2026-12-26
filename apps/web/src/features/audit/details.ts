import { formatPaise } from "@/lib/format/money";
import { formatDay } from "@/lib/format/time";

/**
 * M10-P5c (developer, 26 Dec 2026): an audit entry's details in words an owner can read. The API
 * stores IDs, codes and enums only (never names); here a doctor's or a team member's ID becomes
 * their name when the clinic still has them, statuses, roles and reasons become words, and any
 * other ID is left out (the Record column already says what the entry is about). The CSV export
 * keeps the raw values.
 */
export interface AuditNames {
  readonly doctors: ReadonlyMap<string, string>;
  readonly members: ReadonlyMap<string, string>;
}

const STATUSES: Readonly<Record<string, string>> = {
  BOOKED: "Booked",
  ARRIVED: "Arrived",
  IN_CONSULTATION: "With the doctor",
  COMPLETED: "Completed",
  NO_SHOW: "No-show",
  CANCELLED: "Cancelled",
};

const ROLES: Readonly<Record<string, string>> = { OWNER: "Owner", DOCTOR: "Doctor", FRONT_DESK: "Front desk" };

const SOURCES: Readonly<Record<string, string>> = {
  FRONT_DESK: "Booked by the front desk",
  PHONE: "Booked by phone",
  WHATSAPP: "Booked on WhatsApp",
  PUBLIC_PAGE: "Booked on the clinic page",
  WALK_IN: "Walk-in",
};

const MODES: Readonly<Record<string, string>> = { TOKENS: "Tokens", SLOTS: "Time slots" };

/** Keys whose value is an ID with no name to show: left out. */
const HIDDEN = /(^|_)id$/;

/** "PATIENT_REQUEST" -> "Patient request"; anything else as it is. */
function words(value: string): string {
  if (!/^[A-Z][A-Z0-9_]*$/.test(value)) return value;
  const text = value.toLowerCase().replaceAll("_", " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** "cancel_reason" -> "Cancel reason". */
function label(key: string): string {
  const text = key.replaceAll("_", " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function one(key: string, value: string, names: AuditNames): string | null {
  switch (key) {
    case "doctor_id":
      return names.doctors.get(value) ?? null;
    case "target_user_id":
    case "user_id":
      return names.members.get(value) ?? null;
    case "role":
      return `Role: ${ROLES[value] ?? words(value)}`;
    case "to_role":
      return `New role: ${ROLES[value] ?? words(value)}`;
    case "source":
      return SOURCES[value] ?? words(value);
    case "mode":
      return MODES[value] ?? words(value);
    case "token_number":
      return `Token ${value}`;
    case "from_status":
      // A cancellation or no-show records only where it came from.
      return `Was ${(STATUSES[value] ?? words(value)).toLowerCase()}`;
    case "delivery":
      return `Sent by ${words(value).toLowerCase()}`;
    case "via":
      return value === "owner_invite" || value === "invite" ? "From an invitation" : words(value);
    case "on_date":
      return formatDay(value);
    case "amount_paise":
    case "total_paise":
      return /^-?\d+$/.test(value) ? formatPaise(Number(value)) : value;
    case "fields":
      return `Changed: ${value.split(",").map((f) => f.trim().replaceAll("_", " ")).join(", ")}`;
    case "version":
      return `Version ${value}`;
    default:
      if (HIDDEN.test(key)) return null;
      if (value === "true" || value === "false") return `${label(key)}: ${value === "true" ? "yes" : "no"}`;
      return `${label(key)}: ${words(value)}`;
  }
}

/** The details line: names first, then a status change, then the rest; "–" when nothing is left. */
export function detailsText(metadata: Readonly<Record<string, string>>, names: AuditNames): string {
  const parts: string[] = [];
  const rest = { ...metadata };
  for (const key of ["doctor_id", "target_user_id", "user_id"]) {
    const value = rest[key];
    if (value === undefined) continue;
    delete rest[key];
    const text = one(key, value, names);
    if (text !== null) parts.push(text);
  }
  const from = rest["from"] ?? rest["from_status"];
  const to = rest["to"] ?? rest["status"];
  if (from !== undefined && to !== undefined && (from in STATUSES || to in STATUSES)) {
    parts.push(`${STATUSES[from] ?? words(from)} → ${STATUSES[to] ?? words(to)}`);
    for (const key of ["from", "from_status", "to", "status"]) delete rest[key];
  }
  for (const [key, value] of Object.entries(rest).sort(([a], [b]) => a.localeCompare(b))) {
    const text = one(key, value, names);
    if (text !== null) parts.push(text);
  }
  return parts.length === 0 ? "–" : parts.join(" · ");
}
