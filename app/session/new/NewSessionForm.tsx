"use client";

import { useEffect, useState } from "react";
import Fold from "@/components/Fold";
import LoadingState from "@/components/LoadingState";
import MaterialsPicker, { choicesFor } from "@/components/MaterialsPicker";
import SessionModePicker from "@/components/SessionModePicker";
import { SESSION_MODES, sessionMode } from "@/lib/sessionModes";
import SubjectPicker from "@/components/SubjectPicker";
import ExpectationPicker from "@/components/ExpectationPicker";
import LevelControls from "@/components/LevelControls";
import type { LevelSpread } from "@/components/LevelSpreadPicker";
import { createLearningSessionAction } from "@/lib/actions/sessions";
import { COULD_NOT_REACH, failureOf, isRedirectSignal } from "@/lib/actionResult";
import { SUBJECTS, gradeName } from "@/types/child";
import type { AchievementLevel, Grade, Subject } from "@/types/child";
import type { GradeId, Program, SubjectId } from "@/types/curriculum";
import type { ExtraKind, SessionInputType } from "@/types/session";

type ChildOption = { id: string; nickname: string; grade: string; kind?: "student" | "class" };


export default function NewSessionForm({
  childProfiles,
  showLevel = false,
  initialChildId,
  initialSubject,
  initialExpectation,
  initialProgram,
  initialMode,
}: {
  childProfiles: ChildOption[];
  /** Teachers and homeschoolers place a learner on the chart; parents do not. */
  showLevel?: boolean;
  /** Preselection carried over from a Continue card on the dashboard. */
  initialChildId?: string;
  /** Preselection carried over from /curriculum, so "Plan this" arrives ready. */
  initialSubject?: string;
  initialExpectation?: string;
  initialProgram?: string;
  /** The door chosen on /start, so the same question is not asked twice. */
  initialMode?: string;
}) {
  const [childId, setChildId] = useState(
    childProfiles.some((c) => c.id === initialChildId)
      ? (initialChildId as string)
      : (childProfiles[0]?.id ?? "")
  );
  // Arriving from /curriculum's "Plan this" means she has already said what
  // to teach, so start where that leaves her rather than asking for a
  // concern she came here specifically not to have to write.
  const [mode, setMode] = useState<SessionInputType>(
    initialExpectation
      ? "plan"
      : (SESSION_MODES.find((m) => m.id === initialMode)?.id ?? "description")
  );
  const [subject, setSubject] = useState<Subject>(
    SUBJECTS.includes(initialSubject as Subject) ? (initialSubject as Subject) : "language"
  );
  const [expectation, setExpectation] = useState(initialExpectation ?? "");
  const [expectationProgram, setExpectationProgram] = useState<Program["id"] | null>(
    (initialProgram as Program["id"]) ?? null
  );
  const [planGrade, setPlanGrade] = useState<GradeId | null>(null);
  const [level, setLevel] = useState<AchievementLevel | null>(null);
  const [spread, setSpread] = useState<LevelSpread>({});
  const [perLevel, setPerLevel] = useState(true);
  const [extras, setExtras] = useState<ExtraKind[]>([]);
  const [text, setText] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selected = childProfiles.find((c) => c.id === childId);
  const isClass = selected?.kind === "class";
  const selectedGrade = selected?.grade as GradeId | undefined;

  // Planning follows the profile until she says otherwise, and follows it
  // again the moment she picks a different profile — a Grade 1 target left
  // over from the last student would be silently wrong for the next one.
  useEffect(() => {
    setPlanGrade(null);
  }, [childId]);

  // Extras are offered per subject, so a tick can outlive the subject that
  // offered it — and once it is off screen there is no way to untick it.
  // Drop anything the new subject does not offer.
  useEffect(() => {
    const offered = choicesFor(subject);
    setExtras((prev) =>
      prev.every((k) => offered.includes(k)) ? prev : prev.filter((k) => offered.includes(k))
    );
  }, [subject]);

  const grade = planGrade ?? selectedGrade;

  // Levels the room actually contains, in Ontario's order. Two or more of
  // them is what makes a separate worksheet each worth generating.
  const levelsInRoom = (["1", "2", "3", "4"] as AchievementLevel[]).filter(
    (l) => (spread[l] ?? 0) > 0
  );
  const canSplit = isClass && levelsInRoom.length > 1;

  // The report-card prompt reads the comment and nothing else, so the
  // curriculum pin and the extras are not offered where they would be ignored.
  const usesCurriculum = mode !== "paste";
  const picker = grade ? (
    <ExpectationPicker
      subject={subject as SubjectId}
      grade={grade}
      onGradeChange={setPlanGrade}
      childGrade={selectedGrade}
      optional={mode !== "plan"}
      value={expectation}
      onChange={(code, program) => {
        setExpectation(code);
        setExpectationProgram(program ?? null);
      }}
    />
  ) : null;
  const chosen = [
    mode === "description" && expectation ? `Pinned to ${expectation}` : null,
    extras.length ? `${extras.length} extra${extras.length === 1 ? "" : "s"}` : null,
  ].filter(Boolean);

  return (
    <form
      className="space-y-6"
      onSubmit={async (event) => {
        event.preventDefault();
        if (!childId) return setError("Choose a child first.");
        if (mode === "plan" && !expectation) {
          return setError("Choose what to teach, or switch to your own words.");
        }
        // The box is optional only in "plan" mode, and only when empty:
        // two characters is a slip, not a note.
        const note = text.trim();
        if (mode === "plan" ? note.length > 0 && note.length < 5 : note.length < 5) {
          return setError("Tell us a little more so we can help.");
        }
        setSubmitting(true);
        setError(null);
        try {
          // Redirects to /results/[id] when it works; only a failure comes back.
          const result = await createLearningSessionAction({
            childId,
            inputType: mode,
            subject,
            expectationCode: usesCurriculum ? expectation || null : null,
            expectationProgram: usesCurriculum && expectation ? expectationProgram : null,
            planGrade: grade && grade !== selectedGrade ? grade : null,
            achievementLevel: usesCurriculum && !isClass ? level : null,
            achievementSpread:
              usesCurriculum && isClass && Object.keys(spread).length ? spread : null,
            worksheetLevels: usesCurriculum && canSplit && perLevel ? levelsInRoom : [],
            extras: usesCurriculum ? extras : [],
            text: text.trim(),
          });
          const failure = failureOf(result);
          if (failure) setError(failure);
        } catch (err) {
          if (isRedirectSignal(err)) throw err;
          setError(COULD_NOT_REACH);
        } finally {
          setSubmitting(false);
        }
      }}
    >
      {childProfiles.length > 1 ? (
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-pop-night/80">Who is it for?</span>
          <select
            value={childId}
            onChange={(e) => setChildId(e.target.value)}
            className="min-h-[48px] w-full rounded-xl border-[3px] border-pop-night bg-pop-cream px-3 py-2.5 outline-none focus:border-pop-night focus:bg-white focus:ring-4 focus:ring-forest-500/15"
          >
            {childProfiles.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nickname} ({gradeName(c.grade)})
              </option>
            ))}
          </select>
        </label>
      ) : (
        selected && (
          <p className="text-sm text-pop-night/80">
            For <b className="text-pop-night">{selected.nickname}</b> · {gradeName(selected.grade)}
          </p>
        )
      )}

      <SubjectPicker value={subject} onChange={setSubject} />

      <SessionModePicker value={mode} onChange={setMode} />

      {mode === "plan" && picker}

      <label className="block">
        <span className="mb-1.5 block text-sm font-medium text-pop-night/80">
          {sessionMode(mode).label}
        </span>
        <textarea
          rows={mode === "plan" ? 3 : 4}
          required={mode !== "plan"}
          minLength={5}
          maxLength={8000}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={sessionMode(mode).placeholder}
          className="w-full rounded-xl border-[3px] border-pop-night bg-pop-cream px-3 py-2.5 outline-none focus:border-pop-night focus:bg-white focus:ring-4 focus:ring-forest-500/15"
        />
        <span className="mt-1 block text-xs text-pop-night/60">
          Leave out full names, the school&apos;s name and anything else that identifies them.
        </span>
      </label>

      {showLevel && usesCurriculum && (
        <LevelControls
          isClass={isClass}
          level={level}
          onLevel={setLevel}
          spread={spread}
          onSpread={setSpread}
          perLevel={perLevel}
          onPerLevel={setPerLevel}
          levelsInRoom={levelsInRoom}
        />
      )}

      {usesCurriculum && (
        <Fold
          title="More options"
          hint={chosen.length ? chosen.join(" · ") : "Optional. Pin it to the curriculum, or ask for extras."}
        >
          {mode === "description" && picker}
          <MaterialsPicker subject={subject} value={extras} onChange={setExtras} />
        </Fold>
      )}

      {error && (
        <div className="rounded-xl border border-pop-night bg-pop-tangerine p-3 text-sm text-pop-night">
          {error}
        </div>
      )}

      {/* Above the button, not under it: the button is at the bottom of a
          phone screen when it is pressed, and anything below is out of sight. */}
      {submitting && (
        <LoadingState label="Writing the plan. It takes a minute or two, so keep this page open." />
      )}
      <button
        type="submit"
        disabled={submitting}
        className="min-h-[56px] w-full rounded-full border-[3px] border-pop-night bg-pop-pink px-6 py-3 font-display text-base uppercase tracking-wide text-pop-night shadow-pop transition-all hover:bg-pop-yellow disabled:opacity-60"
      >
        {submitting ? "Writing the plan..." : "Make the plan"}
      </button>
    </form>
  );
}
