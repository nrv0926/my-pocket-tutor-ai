import { assignQuestionIds } from "@/lib/worksheetIds";
import { auditAnalysis, type AuditContext } from "@/lib/worksheetQuality";
import type { QualityCounts } from "@/types/quality";
import type { AnalysisResult } from "@/types/session";

/**
 * What every generated plan goes through between the model and the database,
 * whichever door it came in by: the content checks, then ids the server
 * chose.
 *
 * The audit pairs each question with its key before anything is renumbered.
 * Renumbering first would turn a guess ("the third key is probably the third
 * question's") into an id match the audit then has no reason to doubt.
 * assignQuestionIds runs last and is normally a no-op; it is kept because
 * item_observations points at these ids, and the one case the audit leaves a
 * worksheet as it arrived is the case where nothing else would set them.
 */
export function checkedAnalysis(ctx: AuditContext) {
  return (parsed: AnalysisResult): { value: AnalysisResult; quality: QualityCounts } => {
    const { result, quality } = auditAnalysis(parsed, ctx);
    return { value: assignQuestionIds(result), quality };
  };
}
