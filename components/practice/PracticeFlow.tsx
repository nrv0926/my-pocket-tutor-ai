"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import LoadingState from "@/components/LoadingState";
import { COULD_NOT_REACH, type ActionResult } from "@/lib/actionResult";
import { newCaptureKey } from "@/lib/captureKey";
import type { PracticeItem, PracticeResult, SittingEntry } from "@/lib/practice";
import {
  answersToMark,
  countAnswered,
  entriesToSave,
  newSitting,
  step,
  type Sitting,
  type SittingEvent,
} from "@/lib/practiceFlow";
import { readSaved, readStore, saveable, writeStore } from "@/lib/practiceResume";
import type { Accommodation } from "@/types/child";
import type { ModeOfSupport } from "@/types/progress";
import HandbackScreen from "./HandbackScreen";
import HoldButton from "./HoldButton";
import LeavePrompt from "./LeavePrompt";
import QuestionScreen from "./QuestionScreen";
import ReviewScreen from "./ReviewScreen";
import SavedScreen from "./SavedScreen";
import StartScreen from "./StartScreen";
import { useChildScreen } from "./useChildScreen";

/** The three things a sitting asks of the server. */
export interface PracticeCalls {
  score: (answers: { itemId: string; answer: string }[]) => Promise<ActionResult<PracticeResult[]> | undefined>;
  peek: (itemId: string) => Promise<ActionResult<{ answer: string }> | undefined>;
  save: (sitting: {
    captureKey: string;
    mode: ModeOfSupport;
    entries: SittingEntry[];
  }) => Promise<ActionResult<unknown> | undefined>;
}

/**
 * A worksheet done on screen: the grown-up starts it, the child answers one
 * question at a time and hands it back, they go over it together, and only
 * then is it saved.
 *
 * The rules live in lib/practiceFlow.ts. This holds the state, talks to the
 * server through `calls`, and decides which screen is showing.
 */
export default function PracticeFlow({
  storageKey,
  nickname,
  items,
  accommodations,
  signed,
  alreadyRecorded,
  links,
  calls,
}: {
  storageKey: string;
  nickname: string;
  /** Questions only. The answers are not on this device until the review. */
  items: PracticeItem[];
  accommodations: Accommodation[];
  signed: boolean;
  alreadyRecorded: boolean;
  links: { plan: string; print: string; progress: string };
  calls: PracticeCalls;
}) {
  const router = useRouter();
  const ctx = useMemo(() => ({ items, accommodations }), [items, accommodations]);
  const [state, dispatch] = useReducer(
    (s: Sitting, e: SittingEvent) => step(s, e, ctx),
    undefined,
    newSitting,
  );
  const [leaving, setLeaving] = useState(false);
  // One key for the sitting, so a second tap on Save writes nothing new.
  const [captureKey] = useState(() => newCaptureKey());
  const busy = useRef(false);
  const root = useRef<HTMLDivElement>(null);

  const active = state.phase !== "start" && state.phase !== "saved";
  const item = items[state.index];

  useEffect(() => {
    const saved = readSaved(readStore(storageKey), ctx, Date.now());
    if (saved) dispatch({ type: "resume", saved });
  }, [storageKey, ctx]);

  useEffect(() => {
    writeStore(storageKey, saveable(state, ctx, Date.now()));
  }, [storageKey, state, ctx]);

  useEffect(() => {
    root.current?.scrollTo(0, 0);
  }, [state.phase, state.index]);

  useChildScreen(root, active, () => setLeaving(true));

  async function mark() {
    if (busy.current) return;
    busy.current = true;
    dispatch({ type: "mark" });
    try {
      const res = await calls.score(answersToMark(state, ctx));
      if (res?.ok) dispatch({ type: "marked", results: res.data });
      else dispatch({ type: "markFailed", error: res?.error ?? COULD_NOT_REACH });
    } catch {
      dispatch({ type: "markFailed", error: COULD_NOT_REACH });
    } finally {
      busy.current = false;
    }
  }

  async function save() {
    if (busy.current) return;
    busy.current = true;
    dispatch({ type: "save" });
    try {
      const res = await calls.save({ captureKey, mode: state.mode, entries: entriesToSave(state, ctx) });
      if (res?.ok) dispatch({ type: "saved" });
      else dispatch({ type: "saveFailed", error: res?.error ?? COULD_NOT_REACH });
    } catch {
      dispatch({ type: "saveFailed", error: COULD_NOT_REACH });
    } finally {
      busy.current = false;
    }
  }

  async function peek(itemId: string): Promise<string | null> {
    try {
      const res = await calls.peek(itemId);
      return res?.ok ? res.data.answer : null;
    } catch {
      return null;
    }
  }

  function leave() {
    writeStore(storageKey, null);
    router.push(links.plan);
  }

  return (
    <div
      ref={root}
      data-practice={state.phase}
      className="fixed inset-0 z-50 overflow-y-auto overscroll-contain bg-pop-cream"
    >
      {active && (
        <div className="flex justify-end px-4 py-3 sm:px-6">
          <HoldButton label="Grown-ups: hold to leave" onHeld={() => setLeaving(true)} />
        </div>
      )}

      {active && leaving && <LeavePrompt onStay={() => setLeaving(false)} onLeave={leave} />}

      {state.phase === "start" && (
        <StartScreen
          links={links}
          nickname={nickname}
          typed={items.filter((i) => i.answerMode === "number").length}
          spoken={items.filter((i) => i.answerMode === "adult").length}
          alreadyRecorded={alreadyRecorded}
          onStart={(working) => dispatch({ type: "start", working })}
        />
      )}

      {state.phase === "questions" && item && (
        <QuestionScreen
          item={item}
          index={state.index}
          total={items.length}
          typed={state.typed[item.id] ?? ""}
          heard={state.heard[item.id] ?? null}
          signed={signed}
          onTyped={(value) => dispatch({ type: "typed", itemId: item.id, value })}
          onNext={() => dispatch({ type: "next", itemId: item.id })}
          onBack={state.index > 0 ? () => dispatch({ type: "back" }) : null}
          onHeard={(verdict) => dispatch({ type: "heard", itemId: item.id, verdict })}
          onPeek={() => peek(item.id)}
        />
      )}

      {state.phase === "handback" && (
        <HandbackScreen
          answered={countAnswered(state, ctx)}
          total={items.length}
          error={state.error}
          onBack={() => dispatch({ type: "back" })}
          onMark={() => void mark()}
        />
      )}

      {state.phase === "marking" && (
        <div className="mx-auto max-w-xl px-4 py-10 sm:px-6">
          <LoadingState label="Marking…" />
        </div>
      )}

      {state.phase === "review" && (
        <ReviewScreen
          nickname={nickname}
          items={items}
          typed={state.typed}
          expected={state.expected}
          verdicts={state.verdicts}
          onVerdict={(itemId, verdict) => dispatch({ type: "verdict", itemId, verdict })}
          mode={state.mode}
          onMode={(mode) => dispatch({ type: "mode", mode })}
          saving={state.saving}
          error={state.error}
          onSave={() => void save()}
        />
      )}

      {state.phase === "saved" && <SavedScreen nickname={nickname} links={links} />}
    </div>
  );
}
