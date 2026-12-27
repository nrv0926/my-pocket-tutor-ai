"use client";

import { useRef } from "react";
import PracticeFlow, { type PracticeCalls } from "@/components/practice/PracticeFlow";
import {
  displayAnswer,
  expectedAnswer,
  markSitting,
  needsMinusKey,
  settleSitting,
  toPracticeItems,
} from "@/lib/practice";
import type { Worksheet } from "@/types/session";

/**
 * A made-up worksheet, chosen so every kind of question is on it: a typed
 * number, a spoken word, a key that carries its working, a key with a unit,
 * a below-zero answer, and one whose key disagrees with itself.
 *
 * Unlike the real page, the answers ARE in this browser — there is no
 * server here to keep them on. That is the one thing this preview cannot
 * show, and tests/practice.test.ts and tests/practicePage.test.ts cover it.
 */
const WORKSHEET: Worksheet = {
  title: "Preview worksheet",
  difficulty: "easy",
  questions: [
    { id: "q1", prompt: "12 + 7 = ?", answer: "19", difficulty: "easy" },
    { id: "q2", prompt: "Read this word out loud:\n\nfrog", answer: "frog", difficulty: "easy" },
    { id: "q3", prompt: "231 + 145 = ?", answer: "376", difficulty: "medium" },
    {
      id: "q4",
      prompt: "A ribbon is 1.5 m long. 30 cm is cut off. How many centimetres are left?",
      answer: "120 cm",
      difficulty: "medium",
    },
    { id: "q5", prompt: "It is 3 degrees. The temperature falls by 7 degrees. What is it now?", answer: "-4", difficulty: "hard" },
    { id: "q6", prompt: "3 × 4 = ?", answer: "4", difficulty: "hard" },
  ],
};

const ANSWER_KEY = [
  { questionId: "q1", answer: "19" },
  { questionId: "q2", answer: "frog" },
  { questionId: "q3", answer: "376 — no carry needed" },
  { questionId: "q4", answer: "120 cm" },
  { questionId: "q5", answer: "-4" },
  { questionId: "q6", answer: "3 × 4 = 12" },
];

const ITEMS = toPracticeItems(WORKSHEET, ANSWER_KEY);
const SIGNED = needsMinusKey(WORKSHEET, ANSWER_KEY);
const pause = () => new Promise((r) => setTimeout(r, 150));

declare global {
  interface Window {
    /** What the last save would have written. Read by the browser check. */
    __practiceSaved?: unknown;
  }
}

export default function PracticePreview({
  failFirst,
  alreadyRecorded,
}: {
  failFirst: "score" | "save" | null;
  alreadyRecorded: boolean;
}) {
  const failed = useRef(false);
  const failOnce = (kind: "score" | "save") => {
    if (failFirst !== kind || failed.current) return false;
    failed.current = true;
    return true;
  };

  const calls: PracticeCalls = {
    score: async (answers) => {
      await pause();
      if (failOnce("score")) return { ok: false, error: "We couldn't mark that just now. Please try again." };
      return { ok: true, data: markSitting(WORKSHEET, ANSWER_KEY, answers) };
    },
    peek: async (itemId) => {
      await pause();
      const question = WORKSHEET.questions.find((q) => q.id === itemId);
      const key = ANSWER_KEY.find((k) => k.questionId === itemId);
      if (!question) return { ok: false, error: "We couldn't find that." };
      if (expectedAnswer(question, key) !== null) {
        return { ok: false, error: "That answer is shown when you go over it together at the end." };
      }
      return { ok: true, data: { answer: displayAnswer(question, key) } };
    },
    save: async (sitting) => {
      await pause();
      if (failOnce("save")) {
        return { ok: false, error: "We couldn't save that. Nothing was recorded — please try again." };
      }
      const settled = settleSitting(WORKSHEET, ANSWER_KEY, sitting.entries);
      if (!settled) return { ok: false, error: "That doesn't match this worksheet any more." };
      window.__practiceSaved = { captureKey: sitting.captureKey, mode: sitting.mode, items: settled };
      return { ok: true, data: null };
    },
  };

  return (
    <PracticeFlow
      storageKey="pocket-tutor:practice:preview"
      nickname="Learner"
      items={ITEMS}
      accommodations={[]}
      signed={SIGNED}
      alreadyRecorded={alreadyRecorded}
      links={{ plan: "/qa-preview", print: "/qa-preview", progress: "/qa-preview" }}
      calls={calls}
    />
  );
}
