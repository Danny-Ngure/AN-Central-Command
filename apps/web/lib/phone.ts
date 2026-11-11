// Kenyan phone-number normalisation — the single source of truth for every
// tel: / sms: / wa.me link in the app.
//
// WHY THIS EXISTS
// ---------------
// Phones reach us in four shapes, because coordinators type them the way Kenyans
// say them and the IEBC register exports them differently again:
//
//     0715562217        local      (how everyone writes it)
//     +254715562217     E.164      (how we store it, ideally)
//     254715562217      E.164 sans '+'
//     715562217         bare subscriber number
//
// The old PhoneActions did `phone.startsWith('+') ? phone : '+' + phone`, which
// turned "0715562217" into "+0715562217" and produced wa.me/0715562217 —
// WhatsApp then reports: "The username @0715562217 isn't on WhatsApp."
// 17 of 48 active team members were stored in local format, so WhatsApp was
// silently broken for roughly a third of the roster.
//
// wa.me REQUIRES international digits with NO leading '+' and NO leading zero.
// tel:/sms: want the '+' form. Hence two helpers over one normaliser.
//
// Keep this in sync with normalisePhone() in app/api/data-import/commit/route.ts,
// which applies the same rules at ingest time.

/** Kenyan mobile prefixes after the country code: 7xxxxxxxx (Safaricom/Airtel) and 1xxxxxxxx (Telkom). */
const KE_SUBSCRIBER = /^[71]\d{8}$/;

/**
 * Normalise any Kenyan phone spelling to strict E.164: `+254XXXXXXXXX`.
 * Returns `null` for anything that is not a valid Kenyan mobile number —
 * including the non-numeric service logins (`ADMIN001`, `VIEWFLAMES`, …),
 * which must never render as a callable link.
 */
export function normalisePhoneKE(raw: string | null | undefined): string | null {
  if (!raw) return null;

  // Strip spaces, dashes, dots and bracketed area-code styling.
  let s = String(raw).replace(/[\s()\-.]/g, '');
  if (!s) return null;

  s = s.replace(/^\+/, '');
  if (!/^\d+$/.test(s)) return null; // ADMIN001, VIEWFLAMES, free text → not a phone

  if (s.startsWith('254')) s = s.slice(3);
  else if (s.startsWith('0')) s = s.slice(1);

  if (!KE_SUBSCRIBER.test(s)) return null;
  return `+254${s}`;
}

/**
 * Digits-only international form for `wa.me/<digits>` — e.g. `254715562217`.
 * Returns `null` when the number is not a valid Kenyan mobile.
 */
export function toWhatsAppDigits(raw: string | null | undefined): string | null {
  const e164 = normalisePhoneKE(raw);
  return e164 ? e164.slice(1) : null; // drop the leading '+'
}

/** Human-friendly display form: `+254 715 562 217`. Falls back to the raw string. */
export function formatPhoneDisplay(raw: string | null | undefined): string {
  const e164 = normalisePhoneKE(raw);
  if (!e164) return raw ? String(raw) : '';
  const d = e164.slice(4); // subscriber digits after +254
  return `+254 ${d.slice(0, 3)} ${d.slice(3, 6)} ${d.slice(6)}`;
}

/** True when the value can actually be called / messaged. */
export function isContactablePhone(raw: string | null | undefined): boolean {
  return normalisePhoneKE(raw) !== null;
}
