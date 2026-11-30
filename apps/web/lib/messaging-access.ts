// Who may use mass messaging (/messages).
//
// Deliberately named people rather than a role: sending to 82,000 voters
// spends real money and carries the campaign's name and legal exposure, so it
// is not something a role should quietly confer. A new chief strategist does
// not inherit the ability to text the constituency on day one - somebody adds
// them here on purpose.
//
// Keyed by full name, like SUPER_ADMIN_NAME in lib/admin.ts, so a changed
// phone or a re-created record cannot silently grant or revoke it.
//
// This file has NO database import on purpose: the top nav is a client
// component and must be able to ask the same question without dragging server
// code into the browser bundle. lib/admin.ts re-exports it for server use.

export const MESSAGING_ALLOWED_NAMES = new Set(['Dan Ngure', 'Alfayo Nelson']);

/**
 * May this person open /messages and dispatch broadcasts?
 *
 * Used for the nav entry AND enforced again on both pages and every API route.
 * Hiding a menu item is presentation, not access control - nothing stops
 * someone typing the URL or POSTing to the endpoint.
 */
export function canUseMessaging(fullName: string | null | undefined): boolean {
  return Boolean(fullName && MESSAGING_ALLOWED_NAMES.has(fullName));
}
