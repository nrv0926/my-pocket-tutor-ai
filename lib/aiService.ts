import Anthropic, {
  APIConnectionError,
  APIConnectionTimeoutError,
  APIError,
  APIUserAbortError,
  AuthenticationError,
  BadRequestError,
  NotFoundError,
  PermissionDeniedError,
  RateLimitError,
  UnprocessableEntityError,
} from "@anthropic-ai/sdk";
import { stubResponse } from "@/lib/aiStub";
import { OutputShapeError } from "@/lib/outputParse";

/**
 * The single Claude entry point for the whole app.
 *
 * - Page code never imports the Anthropic SDK directly. It calls generate()
 *   with a `{ system, user, promptVersion }` built by a module in /prompts.
 * - Every reply is parsed by the caller's `parse`, so what comes back is a
 *   checked value and not a cast (lib/analysisSchema.ts).
 * - A reply that cannot be used — not JSON, or the wrong shape — is asked
 *   for once more, because the adult has already waited for it.
 * - The whole call, retry included, runs inside one wall-clock budget, so it
 *   fails with a sentence instead of being cut off by the host.
 * - When ANTHROPIC_API_KEY is unset it returns a deterministic stub, so the
 *   app runs end to end in demo mode without spending tokens.
 *
 * Streamed rather than awaited in one piece: a class plan with four
 * worksheets takes a couple of minutes to write, and a connection that sits
 * silent that long is the one a proxy drops.
 *
 * No `temperature`, `top_p` or `top_k`: current models reject them.
 */

const DEFAULT_MODEL = "claude-opus-4-7";
const DEFAULT_MAX_TOKENS = 16_000;

/**
 * Wall clock for one generate() call. Vercel stops a function at 300 s
 * (the pages that generate export maxDuration = 300), so this leaves room
 * to log the failure and answer the person.
 */
const DEFAULT_BUDGET_MS = 270_000;
/** A second attempt needs at least this long to be worth starting. */
const MIN_RETRY_MS = 90_000;
const OUTPUT_RETRIES = 1;

let _client: Anthropic | null = null;
function client(): Anthropic {
  if (!_client) _client = new Anthropic();
  return _client;
}

function hasKey(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}

function budgetMs(): number {
  const seconds = Number(process.env.AI_BUDGET_SECONDS);
  return Number.isFinite(seconds) && seconds >= 30 ? seconds * 1000 : DEFAULT_BUDGET_MS;
}

export interface AIRequest<T = unknown> {
  /** The full system prompt (SYSTEM_PROMPT + task addendum). */
  system: string;
  /** The per-request user message (child profile + parent input). */
  user: string;
  /** Versioned ID of the prompt builder. Surfaces in errors + call logs. */
  promptVersion: string;
  /**
   * Turns the reply into a checked value, or throws OutputShapeError. Leave
   * it out only where the raw reply is itself what is being studied.
   */
  parse?: (raw: unknown) => T;
  /** Override the default 16k output cap. */
  maxTokens?: number;
  /**
   * A file for the model to read itself.
   *
   * Claude reads PDFs and images natively, which is why there is no OCR step
   * anywhere in this app. A report card is usually a phone photo taken at an
   * angle or a scan, and an OCR pass over that loses the table structure —
   * which column a comment sits in is most of the meaning. Handing over the
   * document keeps it.
   */
  attachment?: Attachment;
}

export interface Attachment {
  kind: "image" | "pdf";
  /** e.g. "image/jpeg" or "application/pdf". */
  mediaType: string;
  /** Base64, no newlines, no data: prefix. */
  data: string;
}

export interface AIUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheCreationTokens: number;
}

export interface AIResponse<T> {
  result: T;
  /** Summed over every attempt, because every attempt is billed. */
  usage: AIUsage | null;
  model: string;
  /** How many times the model was asked. 0 for a stub. */
  attempts: number;
}

export type OutputFailure = "empty" | "truncated" | "refused" | "not_json" | "wrong_shape";

/**
 * The model answered, and the answer cannot be used.
 *
 * The message never carries the reply itself. It used to quote the first
 * 200 characters, which is how a child's details end up in a log.
 */
export class AIOutputError extends Error {
  readonly reason: OutputFailure;
  constructor(reason: OutputFailure, promptVersion: string) {
    super(`The model's reply could not be used (${reason}; prompt: ${promptVersion})`);
    this.name = "AIOutputError";
    this.reason = reason;
  }
}

export type ServiceFailure = "busy" | "timeout" | "misconfigured" | "rejected" | "unavailable";

/**
 * The call itself failed. `name` is the SDK's class name, which is what
 * ai_calls.error_class records; `kind` is what the person is told.
 */
export class AIServiceError extends Error {
  readonly kind: ServiceFailure;
  constructor(kind: ServiceFailure, sdkName: string, promptVersion: string) {
    super(`Claude call failed (${sdkName}; prompt: ${promptVersion})`);
    this.name = sdkName;
    this.kind = kind;
  }
}

/** Returns the model name a generate() call would currently target. */
export function currentModel(): string {
  return process.env.ANTHROPIC_MODEL || DEFAULT_MODEL;
}

export async function generate<T = unknown>(req: AIRequest<T>): Promise<AIResponse<T>> {
  const model = currentModel();
  const parse = req.parse ?? ((raw: unknown) => raw as T);

  if (!hasKey()) {
    return { result: parse(stubResponse(req.promptVersion)), usage: null, model, attempts: 0 };
  }

  const deadline = Date.now() + budgetMs();
  const usage: AIUsage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheCreationTokens: 0 };

  for (let attempt = 1; ; attempt += 1) {
    try {
      const reply = await callClaude(req, model, deadline - Date.now());
      usage.inputTokens += reply.usage.inputTokens;
      usage.outputTokens += reply.usage.outputTokens;
      usage.cacheReadTokens += reply.usage.cacheReadTokens;
      usage.cacheCreationTokens += reply.usage.cacheCreationTokens;

      if (reply.stopReason === "refusal") throw new AIOutputError("refused", req.promptVersion);
      // Cut off mid-object. Parsing it would fail anyway, less helpfully.
      if (reply.stopReason === "max_tokens") throw new AIOutputError("truncated", req.promptVersion);

      const result = parse(extractJson(reply.text, req.promptVersion));
      return { result, usage, model, attempts: attempt };
    } catch (err) {
      const failure = asOutputError(err, req.promptVersion);
      const worthAsking = failure !== null && failure.reason !== "truncated" && failure.reason !== "refused";
      const canRetry = attempt <= OUTPUT_RETRIES && deadline - Date.now() >= MIN_RETRY_MS;
      if (worthAsking && canRetry) continue;
      throw failure ?? err;
    }
  }
}

function asOutputError(err: unknown, promptVersion: string): AIOutputError | null {
  if (err instanceof AIOutputError) return err;
  if (err instanceof OutputShapeError) {
    const wrapped = new AIOutputError("wrong_shape", promptVersion);
    wrapped.cause = err;
    return wrapped;
  }
  return null;
}

/**
 * The JSON object in a reply.
 *
 * Asked for bare, and usually sent bare. The two ways it is not: wrapped in
 * a markdown fence, or introduced with a sentence. Both are recoverable, so
 * both are recovered before the reply is declared unusable.
 */
export function extractJson(text: string, promptVersion: string): unknown {
  const trimmed = text.trim();
  if (!trimmed) throw new AIOutputError("empty", promptVersion);

  const unfenced = trimmed.replace(/^```[a-zA-Z]*\s*/, "").replace(/\s*```$/, "").trim();
  const first = trimmed.indexOf("{");
  const last = trimmed.lastIndexOf("}");
  const braced = first !== -1 && last > first ? trimmed.slice(first, last + 1) : "";

  for (const candidate of [trimmed, unfenced, braced]) {
    if (!candidate) continue;
    try {
      return JSON.parse(candidate);
    } catch {
      // try the next reading
    }
  }
  throw new AIOutputError("not_json", promptVersion);
}

/**
 * The user turn, with the file first when there is one.
 *
 * Order matters: the API wants a document or image block before the text
 * that refers to it.
 */
function userContent(req: AIRequest<unknown>): string | Anthropic.ContentBlockParam[] {
  const a = req.attachment;
  if (!a) return req.user;

  const source = { type: "base64" as const, data: a.data };
  const file: Anthropic.ContentBlockParam =
    a.kind === "pdf"
      ? { type: "document", source: { ...source, media_type: "application/pdf" } }
      : {
          type: "image",
          source: {
            ...source,
            media_type: a.mediaType as "image/png" | "image/jpeg" | "image/webp" | "image/gif",
          },
        };

  return [file, { type: "text", text: req.user }];
}

interface Reply {
  text: string;
  stopReason: string | null;
  usage: AIUsage;
}

async function callClaude(req: AIRequest<unknown>, model: string, remainingMs: number): Promise<Reply> {
  if (remainingMs <= 0) throw new AIServiceError("timeout", "APIUserAbortError", req.promptVersion);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), remainingMs);
  try {
    const stream = client().messages.stream(
      {
        model,
        max_tokens: req.maxTokens ?? DEFAULT_MAX_TOKENS,
        // Not marked for prompt caching. The block changes with every request
        // (role, expectation, levels), so a cache write was paid at 1.25x on
        // the larger prompts and never read back. Real caching needs the
        // stable part moved ahead of the per-request part first.
        system: req.system,
        messages: [{ role: "user", content: userContent(req) }],
      },
      { signal: controller.signal, maxRetries: 1 },
    );
    const message = await stream.finalMessage();

    return {
      text: message.content
        .filter((b): b is Anthropic.TextBlock => b.type === "text")
        .map((b) => b.text)
        .join(""),
      stopReason: message.stop_reason,
      usage: {
        inputTokens: message.usage.input_tokens,
        outputTokens: message.usage.output_tokens,
        cacheReadTokens: message.usage.cache_read_input_tokens ?? 0,
        cacheCreationTokens: message.usage.cache_creation_input_tokens ?? 0,
      },
    };
  } catch (err) {
    throw asServiceError(err, req.promptVersion) ?? err;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The SDK class, as a name. Spelled out because the SDK leaves `name` as
 * "Error" and a production build minifies constructor names — so the call
 * log recorded "Error" for every kind of failure there is.
 */
function sdkNameOf(err: APIError): string {
  if (err instanceof APIUserAbortError) return "APIUserAbortError";
  if (err instanceof APIConnectionTimeoutError) return "APIConnectionTimeoutError";
  if (err instanceof APIConnectionError) return "APIConnectionError";
  if (err instanceof RateLimitError) return "RateLimitError";
  if (err instanceof AuthenticationError) return "AuthenticationError";
  if (err instanceof PermissionDeniedError) return "PermissionDeniedError";
  if (err instanceof NotFoundError) return "NotFoundError";
  if (err instanceof BadRequestError) return "BadRequestError";
  if (err instanceof UnprocessableEntityError) return "UnprocessableEntityError";
  if (err.status === 529) return "OverloadedError";
  if (typeof err.status === "number" && err.status >= 500) return "InternalServerError";
  return "APIError";
}

function asServiceError(err: unknown, promptVersion: string): AIServiceError | null {
  if (!(err instanceof APIError)) return null;
  const sdkName = sdkNameOf(err);
  const make = (kind: ServiceFailure) => new AIServiceError(kind, sdkName, promptVersion);

  if (err instanceof APIUserAbortError || err instanceof APIConnectionTimeoutError) return make("timeout");
  if (err instanceof RateLimitError || err.status === 529) return make("busy");
  if (err instanceof APIConnectionError) return make("unavailable");

  if (
    err instanceof AuthenticationError ||
    err instanceof PermissionDeniedError ||
    err instanceof NotFoundError
  ) {
    // The operator needs this one spelled out: a wrong key or a retired
    // model name fails every single request. API error text describes the
    // request, not what the parent typed.
    console.error(`[ai] ${sdkName} ${err.status}: ${err.message}`);
    return make("misconfigured");
  }
  if (err instanceof BadRequestError || err instanceof UnprocessableEntityError || err.status === 413) {
    console.error(`[ai] ${sdkName} ${err.status}: ${err.message}`);
    return make("rejected");
  }
  return make("unavailable");
}
