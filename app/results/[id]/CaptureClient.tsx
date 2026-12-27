"use client";

import CaptureCard, { type Accommodation, type CaptureRow } from "@/components/CaptureCard";
import { saveCaptureAction, setSessionExcludedAction } from "@/lib/actions/observations";
import { failureOf } from "@/lib/actionResult";
import type { Worksheet } from "@/types/session";

/**
 * Thin client wrapper: CaptureCard holds the taps, the server action does
 * the writing. Split only because a server action cannot be handed to a
 * component as a prop from a server component without one.
 *
 * CaptureCard reports whatever its callbacks throw. The actions return a
 * failure as a value (lib/actionResult.ts), so it is thrown here, in the
 * browser, where the sentence survives.
 */
function orThrow(failure: string | null): void {
  if (failure) throw new Error(failure);
}

export default function CaptureClient({
  sessionId,
  worksheet,
  answerKey,
  alreadyClosed,
  sessionExcluded,
  accommodations,
}: {
  sessionId: string;
  worksheet: Worksheet;
  answerKey: { questionId: string; answer: string }[];
  alreadyClosed: boolean;
  sessionExcluded: boolean;
  accommodations: Accommodation[];
}) {
  return (
    <CaptureCard
      worksheet={worksheet}
      answerKey={answerKey}
      alreadyClosed={alreadyClosed}
      sessionExcluded={sessionExcluded}
      accommodations={accommodations}
      onSave={async (rows: CaptureRow[], captureKey: string) => {
        orThrow(failureOf(await saveCaptureAction({ sessionId, captureKey, items: rows })));
      }}
      onExcludeSession={async (excluded: boolean, reason: string) => {
        orThrow(failureOf(await setSessionExcludedAction({ sessionId, excluded, reason })));
      }}
    />
  );
}
