// Current campaign news — awards, recognitions and coverage.
//
// Every entry records WHERE it came from. These items end up in briefings and
// speeches, so an unsourced claim here becomes an unsourced claim in public.
// Items sourced from the candidate's own Facebook posts are marked as such
// rather than presented as independent reporting.

export type NewsKind = 'award' | 'media' | 'recognition' | 'acknowledgement';

export interface NewsItem {
  kind: NewsKind;
  /** ISO date of the event itself, not of the post about it. */
  date: string;
  title: string;
  /** Who conferred or published it. */
  by?: string;
  venue?: string;
  summary: string;
  /** Where this record came from, stated plainly. */
  source: string;
  /** Anything the team should know before quoting it. */
  caveats?: string[];
}

export const CAMPAIGN_NEWS: NewsItem[] = [
  {
    kind: 'award',
    date: '2026-09-10',
    title: 'Champions of Progress Award 2026 — Stewardship Laureate of the Year',
    by: 'Swiss Poll International',
    venue: 'Iconic Hotel (Laico)',
    summary:
      'Presented to Nelson Alfayo as the Stewardship Laureate of the Year 2026, billed as "The Heart of Gold Honor". Certificate signed by Benson Wachira, Director, Swiss Poll Int.',
    source: 'Award certificate and event photographs, Hon Nelson Alfayo Facebook page, posted 10 Sep 2026.',
    caveats: [
      'Swiss Poll International is also the pollster behind the 17 Apr 2026 survey in this system showing Nelson Alfayo at 64.6%. The same organisation both polls the race and conferred this award — worth knowing before citing the poll as independent, because opponents can and will make that link.',
    ],
  },
  {
    kind: 'media',
    date: '2026-09-10',
    title: 'Msenangu FM reports the Swisspoll award',
    by: 'Msenangu FM',
    summary:
      'Swahili bulletin: "Nelson Alfayo apata tuzo ya kiongozi anayewatumikia vyema wananchi kutoka kwa kampuni ya utafiti ya Swisspoll International." — Nelson Alfayo receives an award as a leader who serves citizens well, from the research firm Swisspoll International.',
    source: 'Msenangu FM news graphic, shared on the Hon Nelson Alfayo Facebook page, 10 Sep 2026.',
  },
  {
    kind: 'acknowledgement',
    date: '2026-09-15',
    title: 'Public thanks to Nyali residents and the campaign team',
    summary:
      'Acknowledgement post thanking the Alfayo’s Journey team, the people of Nyali "for embracing us with kindness", and Swiss Poll Int. Framed as "a milestone and a rejuvenation of our clarion call. Nyali is calling, and we have answered."',
    source: 'Hon Nelson Alfayo Facebook page, posted 15 Sep 2026.',
  },
];

/**
 * Party-level standing is NOT held.
 *
 * Both polls in this system (Swiss Poll Int. 17 Apr 2026, Politrack Africa
 * 21 Apr 2026) asked a CANDIDATE question — "which candidate would you vote
 * for" — and published candidate percentages only. Neither reports party
 * affiliation or party preference, so "most popular party on the ground" cannot
 * be derived from them without inventing a figure.
 *
 * Surfaced in the UI as a stated gap rather than left blank, so nobody assumes
 * it was simply forgotten.
 */
export const PARTY_STANDING_AVAILABLE = false;

export const PARTY_STANDING_NOTE =
  'No party-level polling is held. Both surveys on file asked which CANDIDATE respondents would vote for and published candidate percentages only — neither measured party preference. A party standing would have to come from a new poll or a pollster’s raw cross-tabs.';
