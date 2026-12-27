import Link from "next/link";
import { notFound } from "next/navigation";
import ConfirmDelete from "@/components/ConfirmDelete";
import { getRole } from "@/lib/role";
import { getServerSupabase } from "@/lib/supabaseServer";
import type { Accommodation, ChildInput, Grade, LearnerKind, LearningNeed } from "@/types/child";
import EditChildClient from "./EditChildClient";

export const dynamic = "force-dynamic";

/**
 * Change a profile, or delete it.
 *
 * A child moves up a grade every September and the page that creates a
 * profile has always said "you can change anything later". RLS scopes the
 * read, so an id that is not theirs is a 404 rather than a hint it exists.
 */
export default async function EditChildPage({ params }: { params: { id: string } }) {
  const supabase = getServerSupabase();
  const { data: child } = await supabase
    .from("children")
    .select(
      "id, nickname, age, kind, grade, location, curriculum, learning_needs, accommodations, main_concern, strengths, weaknesses, parent_goal",
    )
    .eq("id", params.id)
    .maybeSingle();
  if (!child) notFound();

  const isClass = child.kind === "class";
  const initial: ChildInput = {
    kind: (child.kind ?? "student") as LearnerKind,
    nickname: child.nickname,
    age: child.age ?? null,
    grade: child.grade as Grade,
    location: child.location ?? "ON-CA",
    curriculum: (child.curriculum ?? "ontario") as ChildInput["curriculum"],
    learningNeeds: (child.learning_needs ?? []) as LearningNeed[],
    accommodations: (child.accommodations ?? []) as Accommodation[],
    mainConcern: child.main_concern ?? null,
    strengths: child.strengths ?? null,
    weaknesses: child.weaknesses ?? null,
    parentGoal: child.parent_goal ?? null,
  };

  return (
    <div className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
      <header className="mb-6">
        <p className="text-xs font-semibold uppercase tracking-widest text-pop-magenta">
          Edit profile
        </p>
        <h1 className="mt-1 font-display text-3xl text-pop-night">{child.nickname}</h1>
        <p className="mt-2 text-pop-night/80">
          Changes apply to the next plan. Plans you already have stay as they are.
        </p>
        <p className="mt-2 text-sm">
          <Link href="/dashboard" className="text-pop-magenta underline">
            Back to the dashboard
          </Link>
        </p>
      </header>

      <EditChildClient childId={child.id} role={getRole()} initial={initial} />

      <section className="mt-8 rounded-2xl border-[3px] border-pop-night bg-pop-cream p-5">
        <h2 className="font-display text-lg text-pop-night">
          Delete this {isClass ? "class" : "profile"}
        </h2>
        <p className="mb-3 mt-2 text-sm text-pop-night/80">
          Removes {child.nickname} and everything saved for them.
        </p>
        <ConfirmDelete
          target={{ kind: "child", childId: child.id }}
          label={`Delete ${child.nickname}`}
          consequence={`This deletes ${child.nickname}'s profile, every plan and worksheet made for them, the four-week plan, and all recorded progress.`}
        />
      </section>
    </div>
  );
}
