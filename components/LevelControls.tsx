"use client";

import AchievementLevelPicker from "@/components/AchievementLevelPicker";
import LevelSpreadPicker, { type LevelSpread } from "@/components/LevelSpreadPicker";
import type { AchievementLevel } from "@/types/child";

/**
 * Where the learner sits on Ontario's 1–4 chart: one level for a student, a
 * spread of counts for a class. Shown to teachers and homeschoolers only.
 */
export default function LevelControls({
  isClass,
  level,
  onLevel,
  spread,
  onSpread,
  perLevel,
  onPerLevel,
  levelsInRoom,
}: {
  isClass: boolean;
  level: AchievementLevel | null;
  onLevel: (level: AchievementLevel | null) => void;
  spread: LevelSpread;
  onSpread: (spread: LevelSpread) => void;
  perLevel: boolean;
  onPerLevel: (on: boolean) => void;
  /** Levels the room actually contains. Two or more makes a worksheet each worth writing. */
  levelsInRoom: AchievementLevel[];
}) {
  if (!isClass) return <AchievementLevelPicker value={level} onChange={onLevel} />;
  return (
    <>
      <LevelSpreadPicker value={spread} onChange={onSpread} />
      {levelsInRoom.length > 1 && (
        <label className="flex items-start gap-3 rounded-2xl border-[3px] border-pop-night bg-pop-cyan/25 p-4">
          <input
            type="checkbox"
            checked={perLevel}
            onChange={(e) => onPerLevel(e.target.checked)}
            className="mt-0.5 h-5 w-5 shrink-0 accent-pop-magenta"
          />
          <span className="text-sm text-pop-night">
            <b>A worksheet for each level in the room.</b> One lesson,{" "}
            {levelsInRoom.length} worksheets — same skill, sized to each
            group. Takes a little longer to write.
          </span>
        </label>
      )}
    </>
  );
}
