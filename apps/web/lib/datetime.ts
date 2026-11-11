// Meeting date / time formatting — the single source of truth for how a meeting
// time is spelled anywhere in the app, including the WhatsApp/SMS reminder text.
//
// WHY THIS EXISTS
// ---------------
// The en-KE locale renders 2026-11-12T22:10 as "12/11/2026, 22:10:00": an
// all-numeric date and a 24-hour clock. In a reminder sent to a coordinator's
// phone that is genuinely hard to read — "12/11" is ambiguous to anyone used to
// month-first dates, and 22:10 makes a reader do arithmetic.
//
// Everything here spells the day out instead: weekday name, ordinal day, month
// name, and a 12-hour clock with an explicit AM/PM.
//
//     Thursday 12th November 2026, time is 10:10 PM
//
// NOTE ON SECONDS AND AM/PM
// -------------------------
// Seconds are dropped — a meeting is never scheduled to the second, and
// "10:10:00" reads like machine output. AM/PM is always included: "10:10" on its
// own is ambiguous between a morning and an evening meeting, which is exactly the
// mistake a reminder exists to prevent.

/** 1 -> "1st", 2 -> "2nd", 3 -> "3rd", 4 -> "4th", 11/12/13 -> "th". */
export function ordinalDay(day: number): string {
  // 11th, 12th and 13th are the exceptions to the 1st/2nd/3rd pattern.
  if (day % 100 >= 11 && day % 100 <= 13) return `${day}th`;
  switch (day % 10) {
    case 1: return `${day}st`;
    case 2: return `${day}nd`;
    case 3: return `${day}rd`;
    default: return `${day}th`;
  }
}

/** "Thursday 12th November 2026" */
export function formatMeetingDateLong(value: Date | string | number): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const weekday = d.toLocaleDateString('en-GB', { weekday: 'long' });
  const month = d.toLocaleDateString('en-GB', { month: 'long' });
  return `${weekday} ${ordinalDay(d.getDate())} ${month} ${d.getFullYear()}`;
}

/** "10:10 PM" — 12-hour, explicit meridiem, no seconds. */
export function formatTime12(value: Date | string | number): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  // en-US gives an uppercase "PM"; en-GB gives lowercase "pm".
  return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });
}

/** "Thursday 12th November 2026, 10:10 PM" — for headers and list rows. */
export function formatMeetingWhen(value: Date | string | number): string {
  const date = formatMeetingDateLong(value);
  return date ? `${date}, ${formatTime12(value)}` : '';
}

/**
 * The WhatsApp / SMS reminder sent to one invitee.
 *
 *   Hi Irene, this is a reminder for the "Group meeting" on Thursday 12th
 *   November 2026, time is 10:10 PM at the venue Central Command. Please be
 *   punctual. Thanks!
 *
 * `location` is optional — with none, the "at the venue …" clause is dropped
 * rather than left dangling.
 */
export function buildMeetingReminder(opts: {
  firstName: string;
  title: string;
  scheduledAt: Date | string | number;
  location?: string | null;
}): string {
  const { firstName, title, scheduledAt, location } = opts;
  const venue = location?.trim() ? ` at the venue ${location.trim()}` : '';
  return (
    `Hi ${firstName}, this is a reminder for the "${title}" on ` +
    `${formatMeetingDateLong(scheduledAt)}, time is ${formatTime12(scheduledAt)}` +
    `${venue}. Please be punctual. Thanks!`
  );
}
