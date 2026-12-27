import "server-only";

import { explainAIFailure } from "@/lib/aiFailure";
import { currentModel, generate, type Attachment } from "@/lib/aiService";
import { classifyError, logAICall } from "@/lib/observability";
import { QuotaExceededError, consumeAIQuota } from "@/lib/quota";
import type { QualityCounts } from "@/types/quality";

/**
 * One generation on behalf of a signed-in person: quota, model call, log.
 *
 * Four server actions each carried their own copy of these forty lines, and
 * the copies had drifted — the upload path never assigned question ids, the
 * weekly plan stored whatever came back. One path means a rule added here
 * is a rule everywhere.
 *
 * Order is deliberate. Quota is spent BEFORE the call, so a client stuck in
 * a loop cannot run up a bill; the price is that a failed generation still
 * costs one of the day's allowance.
 */
export async function generateForUser<T>(args: {
  childId?: string | null;
  prompt: { system: string; user: string; version: string };
  /** Shape check. Throwing here asks the model once more. */
  parse: (raw: unknown) => T;
  /**
   * Content check, run once on the accepted reply. It may change the value
   * (a wrong answer key is corrected) and what it did is logged with the
   * call, so a prompt that keeps producing bad items shows up as a number.
   */
  audit?: (parsed: T) => { value: T; quality: QualityCounts };
  attachment?: Attachment;
  maxTokens?: number;
}): Promise<{ result: T; model: string }> {
  const { childId = null, prompt } = args;

  try {
    await consumeAIQuota();
  } catch (err) {
    if (err instanceof QuotaExceededError) {
      await logAICall({
        childId,
        promptVersion: prompt.version,
        model: currentModel(),
        status: "quota_exceeded",
        errorClass: "QuotaExceededError",
        latencyMs: 0,
      });
    }
    throw err;
  }

  const startedAt = Date.now();
  let response;
  try {
    response = await generate<T>({
      system: prompt.system,
      user: prompt.user,
      promptVersion: prompt.version,
      parse: args.parse,
      attachment: args.attachment,
      maxTokens: args.maxTokens,
    });
  } catch (err) {
    await logAICall({
      childId,
      promptVersion: prompt.version,
      model: currentModel(),
      status: "error",
      errorClass: classifyError(err),
      latencyMs: Date.now() - startedAt,
    });
    throw explainAIFailure(err) ?? err;
  }

  const audited = args.audit ? args.audit(response.result) : null;

  await logAICall({
    childId,
    promptVersion: prompt.version,
    model: response.model,
    status: "ok",
    latencyMs: Date.now() - startedAt,
    usage: response.usage,
    outputRetries: Math.max(0, response.attempts - 1),
    quality: audited?.quality ?? null,
  });

  return { result: audited ? audited.value : response.result, model: response.model };
}
