import { lastActiveLabel } from "@/features/ops/usage";

import type { ClinicCard } from "./model";

/** "Today, 14:30", "6 days ago" or a date, in the clinic's own zone; "Never" before any use. */
export function lastActive(card: ClinicCard, now: Date = new Date()): string {
  const at = card.usage?.last_active_at;
  return at ? lastActiveLabel(at, card.clinic.timezone, now) : "Never";
}
