import type { Band, MatchResult } from './types.js';

const BAND_RANK: Record<Band, number> = {
  STRONG: 4,
  GOOD: 3,
  MODERATE: 2,
  LIMITED: 1,
  INSUFFICIENT_INFORMATION: 0,
};

export interface RankableListing {
  listingId: string;
  /** ISO 8601 timestamp; compared as a string, so it must be in a single, sortable format (UTC). */
  publishedAt: string;
  result: MatchResult;
}

/**
 * "Best match" ordering (spec §6). Ineligible results are excluded.
 * Order: band, score, confidence, publishedAt (newest first), listingId (ascending).
 * Sorting by band first keeps tiny score differences from dominating the UI order.
 */
export function rankByBestMatch(items: readonly RankableListing[]): RankableListing[] {
  return items
    .filter((i) => i.result.eligible && i.result.band !== null)
    .sort((a, b) => {
      const ra = a.result;
      const rb = b.result;
      return (
        BAND_RANK[rb.band as Band] - BAND_RANK[ra.band as Band] ||
        (rb.score ?? -1) - (ra.score ?? -1) ||
        (rb.confidence ?? 0) - (ra.confidence ?? 0) ||
        (a.publishedAt < b.publishedAt ? 1 : a.publishedAt > b.publishedAt ? -1 : 0) ||
        (a.listingId < b.listingId ? -1 : a.listingId > b.listingId ? 1 : 0)
      );
    });
}
