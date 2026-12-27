import { modeFor, type PracticeItem, type PracticeResult, type SittingEntry, type Working } from "@/lib/practice";
import type { SavedSitting } from "@/lib/practiceResume";
import type { Accommodation } from "@/types/child";
import type { CaptureVerdict, ModeOfSupport } from "@/types/progress";

/**
 * One sitting of on-screen practice, as a state machine.
 *
 *   start      the adult chooses how the child is working
 *   questions  the child answers, one question to a screen
 *   handback   the child is finished and the screen goes back to the adult
 *   marking    the adult asked for the answers; the server is marking
 *   review     adult and child go over it; the adult has the last word
 *   saved      recorded
 *
 * Pure, so every rule about what a tap may do is testable without a
 * browser. An event that does not belong to the current phase or the
 * current question changes nothing — which is what makes a double tap, or a
 * reply that arrives after the adult has left, harmless.
 */

export type Phase = "start" | "questions" | "handback" | "marking" | "review" | "saved";

export interface Sitting {
  phase: Phase;
  working: Working;
  index: number;
  /** What was typed into each number question. Stays on this device. */
  typed: Record<string, string>;
  /** The adult's tap for each question answered out loud. */
  heard: Record<string, CaptureVerdict>;
  /** The answers. Empty until the server releases them for the review. */
  expected: Record<string, string>;
  verdicts: Record<string, CaptureVerdict>;
  mode: ModeOfSupport;
  error: string | null;
  saving: boolean;
}

export type SittingEvent =
  | { type: "start"; working: Working }
  | { type: "typed"; itemId: string; value: string }
  | { type: "next"; itemId: string }
  | { type: "heard"; itemId: string; verdict: CaptureVerdict }
  | { type: "back" }
  | { type: "mark" }
  | { type: "marked"; results: PracticeResult[] }
  | { type: "markFailed"; error: string }
  | { type: "verdict"; itemId: string; verdict: CaptureVerdict }
  | { type: "mode"; mode: ModeOfSupport }
  | { type: "save" }
  | { type: "saved" }
  | { type: "saveFailed"; error: string }
  | { type: "resume"; saved: SavedSitting };

export interface FlowContext {
  items: PracticeItem[];
  accommodations: Accommodation[];
}

export const MAX_TYPED = 20;

export function newSitting(): Sitting {
  return {
    phase: "start",
    working: "alone",
    index: 0,
    typed: {},
    heard: {},
    expected: {},
    verdicts: {},
    mode: "independent",
    error: null,
    saving: false,
  };
}

/** The next screen after a question: the next question, or hand it back. */
function onward(state: Sitting, ctx: FlowContext): Sitting {
  return state.index < ctx.items.length - 1
    ? { ...state, index: state.index + 1 }
    : { ...state, phase: "handback", error: null };
}

export function step(state: Sitting, event: SittingEvent, ctx: FlowContext): Sitting {
  const current = ctx.items[state.index];

  switch (event.type) {
    case "start":
      if (state.phase !== "start" || ctx.items.length === 0) return state;
      return { ...newSitting(), phase: "questions", working: event.working };

    case "resume": {
      if (state.phase !== "start") return state;
      const { working, index, typed, heard, handedBack } = event.saved;
      return { ...newSitting(), phase: handedBack ? "handback" : "questions", working, index, typed, heard };
    }

    case "typed":
      if (state.phase !== "questions" || current?.id !== event.itemId) return state;
      if (current.answerMode !== "number") return state;
      return { ...state, typed: { ...state.typed, [event.itemId]: event.value.slice(0, MAX_TYPED) } };

    case "next":
      // Carries the question it was pressed on, so a second press that
      // lands after the screen has moved does not skip the next question.
      if (state.phase !== "questions" || current?.id !== event.itemId) return state;
      // A question answered out loud moves on when the adult has tapped.
      if (current.answerMode === "adult" && !state.heard[current.id]) return state;
      return onward(state, ctx);

    case "heard":
      if (state.phase !== "questions" || current?.id !== event.itemId) return state;
      if (current.answerMode !== "adult") return state;
      return onward({ ...state, heard: { ...state.heard, [event.itemId]: event.verdict } }, ctx);

    case "back":
      if (state.phase === "handback") return { ...state, phase: "questions", error: null };
      if (state.phase !== "questions" || state.index === 0) return state;
      return { ...state, index: state.index - 1 };

    case "mark":
      if (state.phase !== "handback") return state;
      return { ...state, phase: "marking", error: null };

    case "marked": {
      if (state.phase !== "marking") return state;
      const byId = new Map(event.results.map((r) => [r.itemId, r]));
      const expected: Record<string, string> = {};
      const verdicts: Record<string, CaptureVerdict> = {};
      for (const item of ctx.items) {
        const result = byId.get(item.id);
        expected[item.id] = result?.expected ?? "";
        // The machine's mark for a typed answer, the adult's own tap for a
        // spoken one, and an honest "not sure" if somehow there is neither.
        verdicts[item.id] = result?.verdict ?? state.heard[item.id] ?? "unsure";
      }
      return {
        ...state,
        phase: "review",
        expected,
        verdicts,
        mode: modeFor(state.working, ctx.accommodations),
        error: null,
      };
    }

    case "markFailed":
      if (state.phase !== "marking") return state;
      return { ...state, phase: "handback", error: event.error };

    case "verdict":
      if (state.phase !== "review" || state.saving || !(event.itemId in state.verdicts)) return state;
      return { ...state, verdicts: { ...state.verdicts, [event.itemId]: event.verdict } };

    case "mode":
      if (state.phase !== "review" || state.saving) return state;
      return { ...state, mode: event.mode };

    case "save":
      if (state.phase !== "review" || state.saving) return state;
      return { ...state, saving: true, error: null };

    case "saved":
      if (state.phase !== "review" || !state.saving) return state;
      // The answers have done their job; nothing keeps them on the screen.
      return { ...state, phase: "saved", saving: false, expected: {} };

    case "saveFailed":
      if (state.phase !== "review" || !state.saving) return state;
      return { ...state, saving: false, error: event.error };
  }
}

/** What is sent to be marked: the typed answers, and nothing else. */
export function answersToMark(state: Sitting, ctx: FlowContext): { itemId: string; answer: string }[] {
  return ctx.items
    .filter((i) => i.answerMode === "number")
    .map((i) => ({ itemId: i.id, answer: state.typed[i.id] ?? "" }));
}

/** What is sent to be saved: every question once, with the adult's verdict. */
export function entriesToSave(state: Sitting, ctx: FlowContext): SittingEntry[] {
  return ctx.items.map((i) => ({
    itemId: i.id,
    ...(i.answerMode === "number" ? { typed: state.typed[i.id] ?? "" } : {}),
    verdict: state.verdicts[i.id] ?? "unsure",
  }));
}

export function countRight(state: Sitting, ctx: FlowContext): number {
  return ctx.items.filter((i) => state.verdicts[i.id] === "correct").length;
}

/** How many questions the child had a go at, for the screen they hand back. */
export function countAnswered(state: Sitting, ctx: FlowContext): number {
  return ctx.items.filter((i) =>
    i.answerMode === "number"
      ? (state.typed[i.id] ?? "").trim() !== ""
      : state.heard[i.id] !== undefined && state.heard[i.id] !== "skipped",
  ).length;
}
