// The greeting shown on the welcome screen straight after sign-in.
//
// Keyed by role, with a couple of people named explicitly where the campaign
// uses a specific form of words. Matching is by FULL NAME rather than phone or
// id, the same convention as lib/admin.ts, so a changed number or a re-created
// record cannot silently drop someone back to the generic line.

export interface GreetingPerson {
  fullName: string;
  role: string;
  title?: string | null;
  wardName?: string | null;
}

/**
 * Roles that see the welcome screen: the leadership and the co-ordinators.
 *
 * Ordinary field members - canvassers and polling agents - go straight to the
 * home page. They sign in to do a job, often on a phone in the field, and a
 * splash screen between them and their work is friction, not welcome.
 *
 * This is an allow-list rather than a block-list on purpose: a role added to
 * the enum later defaults to NO splash, which is the harmless way to be wrong.
 * The 'View-As:' preview logins are canvassers, so they are excluded too.
 */
const GREETED_ROLES = new Set([
  'candidate',
  'campaign_manager',
  'chief_strategist',
  'constituency_coordinator',
  'patron_ceo',
  'ward_coordinator',
  'assistant_ward_coordinator',
  'polling_station_lead',
  'influence_liaison',
  'media_head',
  'comms_head',
  'tech_lead',
  'finance_lead',
]);

export function shouldShowWelcome(role: string): boolean {
  return GREETED_ROLES.has(role);
}

/** People the campaign greets with a specific form of words. */
const BY_NAME: Record<string, string> = {
  'Benson Imoli': 'Welcome Team Leader, Alfayo Nelson Hope Foundation',
};

/**
 * Roles whose enum label beats the person's free-text title.
 *
 * Only for roles where the title in the database is vaguer than the role
 * itself - Dan Ngure's title is the single word "Technology", so "Welcome Tech
 * Lead Dan Ngure" reads better. Everybody else is greeted by their own title
 * first, because the titles are more specific than the enum: Arnold Baya and
 * Cavins Omino are both role 'campaign_manager', but they are the Assistant
 * Campaign Director and the Director of Programs. Greeting either of them
 * "Campaign Manager" would state a position they do not hold.
 */
const ROLE_LABEL: Record<string, string> = {
  tech_lead: 'Tech Lead',
  media_head: 'Media Head',
  canvasser: 'Team Member',
};

/**
 * Build the welcome line, e.g.
 *   Welcome Nyali MP Hon Alfayo Nelson
 *   Welcome Team Leader, Alfayo Nelson Hope Foundation
 *   Welcome Tech Lead Dan Ngure
 *   Welcome Mkomani Co-ordinator Everlyn Ngoto
 */
export function greetingFor(p: GreetingPerson): string {
  const named = BY_NAME[p.fullName];
  if (named) return named;

  // The "View-As: Kadzandani" preview logins are scopes, not people.
  // "Welcome Team Member View-As: Kadzandani" reads as a mistake.
  const viewAs = /^View-As:\s*(.+)$/i.exec(p.fullName);
  if (viewAs) return `Welcome - viewing as ${viewAs[1].trim()}`;

  // The candidate is greeted by the seat being contested.
  if (p.role === 'candidate') return `Welcome Nyali MP Hon ${p.fullName}`;

  // Coordinators are greeted by their ward, which is the thing they own.
  if (p.role === 'ward_coordinator') {
    return p.wardName
      ? `Welcome ${p.wardName} Co-ordinator ${p.fullName}`
      : `Welcome Ward Co-ordinator ${p.fullName}`;
  }
  if (p.role === 'assistant_ward_coordinator') {
    return p.wardName
      ? `Welcome Assistant ${p.wardName} Co-ordinator ${p.fullName}`
      : `Welcome Assistant Ward Co-ordinator ${p.fullName}`;
  }

  const label = ROLE_LABEL[p.role];
  if (label) return `Welcome ${label} ${p.fullName}`;

  // The person's own title, which is more specific than the role enum.
  // Strip any trailing qualifier after a middot - the titles carry notes like
  // "Assistant Ward Representative - deputy to Victor Ogambi", which belongs
  // on the team page and not in a greeting.
  const title = p.title?.split('·')[0]?.trim();
  if (title) return `Welcome ${title} ${p.fullName}`;

  // Never show the raw enum ("influence_liaison") to a person.
  return `Welcome ${p.fullName}`;
}
