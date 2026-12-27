import Link from "next/link";

export default function SavedScreen({
  nickname,
  links,
}: {
  nickname: string;
  links: { plan: string; progress: string };
}) {
  return (
    <div className="mx-auto max-w-xl px-4 py-16 text-center sm:px-6">
      <h1 className="font-display text-4xl text-pop-night">Saved. Well done, {nickname}.</h1>
      <p className="mt-3 text-pop-night/80">Grown-up: this now counts towards what to teach next.</p>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <Link
          href={links.progress}
          className="rounded-full border-[3px] border-pop-night bg-pop-pink px-5 py-3 font-display text-sm text-pop-night shadow-pop-sm hover:bg-pop-yellow"
        >
          See what to do next
        </Link>
        <Link
          href={links.plan}
          className="rounded-full border-[3px] border-pop-night bg-white px-5 py-3 font-display text-sm text-pop-night"
        >
          Back to the plan
        </Link>
      </div>
    </div>
  );
}
