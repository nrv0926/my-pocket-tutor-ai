import { MAX_TYPED, type FlowContext, type Sitting } from "@/lib/practiceFlow";
import type { Working } from "@/lib/practice";
import type { CaptureVerdict } from "@/types/progress";

/**
 * A sitting in progress, as kept in the tab's own storage.
 *
 * A phone reloads a page it has put in the background, and a child who has
 * answered five questions should not have to answer them again because a
 * grown-up took a call. Only what the child and adult entered is kept —
 * never an answer from the key — and only on this device, for this tab.
 */
export interface SavedSitting {
  working: Working;
  index: number;
  typed: Record<string, string>;
  heard: Record<string, CaptureVerdict>;
  handedBack: boolean;
}

const SAVED_VERSION = 1;
export const SAVED_FOR_MS = 2 * 60 * 60 * 1000;
const VERDICTS: CaptureVerdict[] = ["correct", "wrong", "skipped", "unsure"];

export function saveable(state: Sitting, ctx: FlowContext, now: number): string | null {
  if (state.phase === "start" || state.phase === "saved") return null;
  return JSON.stringify({
    v: SAVED_VERSION,
    at: now,
    ids: ctx.items.map((i) => i.id),
    working: state.working,
    index: state.index,
    typed: state.typed,
    heard: state.heard,
    // The review is never restored: its answers came from the server and
    // are asked for again, by the adult, rather than kept in storage.
    handedBack: state.phase !== "questions",
  });
}

/** Read a stored sitting back. Anything unexpected is treated as nothing. */
export function readSaved(raw: string | null, ctx: FlowContext, now: number): SavedSitting | null {
  if (!raw) return null;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof data !== "object" || data === null) return null;
  const d = data as Record<string, unknown>;

  if (d.v !== SAVED_VERSION || typeof d.at !== "number") return null;
  if (now - d.at > SAVED_FOR_MS || now < d.at) return null;
  const ids = ctx.items.map((i) => i.id);
  if (!Array.isArray(d.ids) || d.ids.length !== ids.length || d.ids.some((id, n) => id !== ids[n])) return null;
  if (d.working !== "alone" && d.working !== "helped") return null;
  if (typeof d.index !== "number" || !Number.isInteger(d.index) || d.index < 0 || d.index >= ids.length) return null;
  if (typeof d.typed !== "object" || d.typed === null || typeof d.heard !== "object" || d.heard === null) return null;

  const typed: Record<string, string> = {};
  const heard: Record<string, CaptureVerdict> = {};
  for (const item of ctx.items) {
    const t = (d.typed as Record<string, unknown>)[item.id];
    if (item.answerMode === "number" && typeof t === "string") typed[item.id] = t.slice(0, MAX_TYPED);
    const h = (d.heard as Record<string, unknown>)[item.id];
    if (item.answerMode === "adult" && VERDICTS.includes(h as CaptureVerdict)) heard[item.id] = h as CaptureVerdict;
  }
  return { working: d.working, index: d.index, typed, heard, handedBack: d.handedBack === true };
}

export function readStore(key: string): string | null {
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeStore(key: string, value: string | null): void {
  try {
    if (value === null) window.sessionStorage.removeItem(key);
    else window.sessionStorage.setItem(key, value);
  } catch {
    // Storage is a convenience here. A browser that refuses it loses only
    // the ability to survive a reload.
  }
}
