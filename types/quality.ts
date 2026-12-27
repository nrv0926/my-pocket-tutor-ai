/**
 * What the content checks did to one generated plan
 * (lib/worksheetQuality.ts). Counts only — never the question or the answer
 * that was changed — because this is what gets logged with the call.
 */
export interface QualityCounts {
  /** Answer keys that disagreed with their own arithmetic and were fixed. */
  keysCorrected: number;
  /** Questions removed: outside the grade's number range, or unanswerable. */
  itemsDropped: number;
}
