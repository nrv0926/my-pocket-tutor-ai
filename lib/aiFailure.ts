import { UserFacingError } from "@/lib/actionErrors";
import { AIOutputError, AIServiceError, type OutputFailure, type ServiceFailure } from "@/lib/aiService";

/**
 * A failed generation, in words for the person who was waiting on it.
 *
 * Each sentence says what happened, whether anything was lost, and what to
 * do next — in that order, because "try again" with no reason reads as the
 * app shrugging.
 */

const SERVICE: Record<ServiceFailure, string> = {
  busy:
    "The AI service is full right now. Give it a minute and try again — nothing you entered was lost.",
  timeout:
    "That took too long, so we stopped rather than keep you waiting. Try again; ticking fewer extras or levels makes it quicker.",
  misconfigured:
    "The AI service isn't set up correctly on our side, so no plan was made. We've logged it — please try again later.",
  rejected:
    "The AI service couldn't read that. If you attached a file, try a clearer photo or a shorter PDF.",
  unavailable:
    "The AI service is having trouble right now. Try again in a few minutes — nothing you entered was lost.",
};

const INCOMPLETE =
  "The plan came back incomplete, so we didn't save it. Try again — it nearly always works the second time.";

const OUTPUT: Record<OutputFailure, string> = {
  truncated:
    "That plan ran long and was cut off before it finished, so we didn't save it. Try again with fewer extras or levels ticked.",
  refused:
    "The AI service wouldn't write a plan from that. Try describing what's going on in different words.",
  empty: INCOMPLETE,
  not_json: INCOMPLETE,
  wrong_shape: INCOMPLETE,
};

/** Null when the error is not an AI failure and the caller should decide. */
export function explainAIFailure(err: unknown): UserFacingError | null {
  const message =
    err instanceof AIServiceError
      ? SERVICE[err.kind]
      : err instanceof AIOutputError
        ? OUTPUT[err.reason]
        : null;
  if (!message) return null;
  const friendly = new UserFacingError(message);
  friendly.cause = err;
  return friendly;
}
