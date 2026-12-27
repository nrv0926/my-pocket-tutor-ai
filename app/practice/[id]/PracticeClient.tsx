"use client";

import PracticeFlow from "@/components/practice/PracticeFlow";
import { peekAnswerAction, savePracticeAction, scorePracticeAction } from "@/lib/actions/practice";
import type { PracticeItem } from "@/lib/practice";
import type { Accommodation } from "@/types/child";

/**
 * On-screen practice for one saved worksheet, wired to the server.
 *
 * What arrives here is everything the browser is given: the questions and
 * how each is answered. The three server actions are the only way anything
 * else gets in or out.
 */
export default function PracticeClient({
  sessionId,
  childId,
  nickname,
  items,
  accommodations,
  signed,
  alreadyRecorded,
}: {
  sessionId: string;
  childId: string;
  nickname: string;
  items: PracticeItem[];
  accommodations: Accommodation[];
  signed: boolean;
  alreadyRecorded: boolean;
}) {
  return (
    <PracticeFlow
      storageKey={`pocket-tutor:practice:${sessionId}`}
      nickname={nickname}
      items={items}
      accommodations={accommodations}
      signed={signed}
      alreadyRecorded={alreadyRecorded}
      links={{
        plan: `/results/${sessionId}`,
        print: `/print/${sessionId}`,
        progress: `/progress/${childId}`,
      }}
      calls={{
        score: (answers) => scorePracticeAction({ sessionId, answers }),
        peek: (itemId) => peekAnswerAction({ sessionId, itemId }),
        save: (sitting) => savePracticeAction({ sessionId, ...sitting }),
      }}
    />
  );
}
