import ConfirmDelete from "@/components/ConfirmDelete";
import Fold from "@/components/Fold";
import HealthPanel from "@/components/HealthPanel";
import SetupStatus from "@/components/SetupStatus";
import { readHealth } from "@/lib/health";
import { runSetupChecks } from "@/lib/setupCheck";
import Link from "next/link";
import RoleSwitcher from "@/components/RoleSwitcher";
import { getRole } from "@/lib/role";
import { getServerSupabase, isSupabaseConfigured } from "@/lib/supabaseServer";

export const dynamic = "force-dynamic";

/** RLS scopes this to the signed-in person. Empty if anything is not set up. */
async function readProfiles(): Promise<{ id: string; nickname: string; grade: string }[]> {
  if (!isSupabaseConfigured()) return [];
  try {
    const { data } = await getServerSupabase()
      .from("children")
      .select("id, nickname, grade")
      .order("created_at", { ascending: true });
    return (data ?? []).map((c) => ({ id: c.id, nickname: c.nickname, grade: c.grade }));
  } catch {
    return [];
  }
}

export default async function SettingsPage() {
  const role = getRole();
  // Asked here rather than on the dashboard: this is where someone goes
  // when something is not working, and a permanent banner elsewhere would
  // be noise once it is fixed.
  const [checks, health, profiles] = await Promise.all([
    runSetupChecks(),
    readHealth(),
    readProfiles(),
  ]);
  return (
    <div className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
      <header className="mb-6">
        <p className="text-xs font-semibold uppercase tracking-widest text-pop-magenta">
          Settings
        </p>
        <h1 className="mt-1 font-display text-3xl text-pop-night">Your account.</h1>
      </header>

      <div className="mb-6 empty:hidden">
        <SetupStatus checks={checks} />
      </div>

      <section className="mb-6 rounded-2xl border-[3px] border-pop-night bg-white p-5 shadow-pop-sm">
        <h2 className="font-display text-lg text-pop-night">Profiles</h2>
        {profiles.length === 0 ? (
          <p className="mt-2 text-sm text-pop-night/80">No profiles yet.</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {profiles.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-3 text-sm">
                <span className="min-w-0 truncate text-pop-night">
                  {p.nickname}
                  <span className="text-pop-night/60">
                    {" · "}
                    {p.grade === "K" ? "Kindergarten" : `Grade ${p.grade}`}
                  </span>
                </span>
                <Link
                  href={`/children/${p.id}/edit`}
                  className="inline-flex min-h-[44px] shrink-0 items-center text-pop-magenta underline underline-offset-2"
                >
                  Edit or delete
                </Link>
              </li>
            ))}
          </ul>
        )}
        <Link
          href="/children/new"
          className="mt-4 inline-flex min-h-[44px] items-center rounded-full border border-pop-night px-4 py-2 text-sm font-medium text-pop-magenta hover:bg-pop-cyan"
        >
          Add a profile
        </Link>
      </section>

      <section className="mb-6 rounded-2xl border-[3px] border-pop-night bg-white p-5 shadow-pop-sm">
        <h2 className="font-display text-lg text-pop-night">What are you planning for?</h2>
        <p className="mt-2 text-sm text-pop-night/80">
          This changes the questions we ask and how every plan is written. Switch
          whenever — plans you already have are not touched.
        </p>
        <div className="mt-4">
          <RoleSwitcher current={role} next="/settings" />
        </div>
      </section>

      <section className="mb-6 rounded-2xl border-[3px] border-pop-night bg-white p-5 shadow-pop-sm">
        <h2 className="font-display text-lg text-pop-night">Privacy</h2>
        <p className="mt-2 text-sm text-pop-night/80">
          We never use your data to train AI models. An uploaded file is read
          once and deleted as soon as its plan is written — there is no setting
          that keeps it.
        </p>
        <p className="mt-3 text-xs">
          <Link href="/privacy" className="text-pop-magenta underline">Read the privacy promise</Link>
          {" · "}
          <Link href="/security" className="text-pop-magenta underline">Security details</Link>
        </p>
      </section>

      <section className="mb-6 rounded-2xl border-[3px] border-pop-night bg-white p-5 shadow-pop-sm">
        <h2 className="font-display text-lg text-pop-night">Subscription</h2>
        <p className="mt-2 text-sm text-pop-night/80">
          You&apos;re on the <strong>Free</strong> plan. Paid plans aren&apos;t switched
          on yet, so nothing here will charge you.
        </p>
        <Link
          href="/pricing"
          className="mt-3 inline-flex min-h-[44px] items-center rounded-full bg-pop-pink px-4 py-2 text-sm font-semibold text-pop-night hover:bg-pop-yellow"
        >
          See plans
        </Link>
      </section>

      <section className="mb-6 rounded-2xl border-[3px] border-pop-night bg-white p-5 shadow-pop-sm">
        <h2 className="font-display text-lg text-pop-night">Sign out</h2>
        <form action="/auth/signout" method="post" className="mt-3">
          <button
            type="submit"
            className="min-h-[44px] rounded-full border-[3px] border-pop-night px-4 py-2 text-sm font-medium text-pop-night hover:bg-pop-cream"
          >
            Sign out of this device
          </button>
        </form>
      </section>

      <section className="rounded-2xl border border-pop-night bg-pop-tangerine p-5">
        <h2 className="font-display text-lg text-pop-night">Delete account</h2>
        <p className="mb-3 mt-2 text-sm text-pop-night/80">
          Removes every profile, plan, worksheet, file and progress record, then signs you out.
        </p>
        <ConfirmDelete
          target={{ kind: "account" }}
          label="Delete my account"
          consequence="This deletes every profile and everything saved for them — plans, worksheets, four-week plans and all recorded progress."
        />
      </section>

      {/* Counts and list-price spend from this account's own call log. Useful
          to whoever runs the site, noise to a parent, so it is here and shut. */}
      {health && (
        <div className="mt-6">
          <Fold title="How the plan writer is doing" hint="Counts, waits and cost for this account.">
            <HealthPanel health={health} />
          </Fold>
        </div>
      )}
    </div>
  );
}
