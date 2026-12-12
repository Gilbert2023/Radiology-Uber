// Reminder calls: every patient booked for tomorrow should be phoned the day before.
// Computed live, so a patient drops off the list as soon as the call is logged (or the booking changes).
import { q, one } from "@/lib/db";
import { localDate, addDays, zonedToUtc } from "@/lib/time";
import { APPT_SELECT } from "./queries";

export const reminderDay = () => addDays(localDate(), 1);

export async function remindersDue() {
  const day = reminderDay();
  return q(`${APPT_SELECT} WHERE a.status='BOOKED' AND a.scheduled_start >= $1 AND a.scheduled_start < $2 AND a.reminder_at IS NULL ORDER BY a.scheduled_start`,
    [zonedToUtc(day), zonedToUtc(addDays(day, 1))]);
}

export async function remindersDueCount(): Promise<number> {
  const day = reminderDay();
  const r = await one<{ n: number }>(`SELECT count(*)::int AS n FROM appointments a WHERE a.status='BOOKED' AND a.scheduled_start >= $1 AND a.scheduled_start < $2 AND a.reminder_at IS NULL`,
    [zonedToUtc(day), zonedToUtc(addDays(day, 1))]);
  return r?.n ?? 0;
}

/** True when this booking is for tomorrow and nobody has logged a reminder yet. */
export function reminderDueFor(a: { status: string; scheduled_start: string | Date; reminder_at: unknown }) {
  return a.status === "BOOKED" && !a.reminder_at && localDate(a.scheduled_start) === reminderDay();
}
