import Link from "next/link";

/**
 * The same worksheet, two ways: on this screen or on paper.
 *
 * Both end in the same record of how each question went, so neither is the
 * lesser choice. A class only gets paper — one screen cannot be shared by
 * thirty children, and there is no one learner to record against.
 */
export default function WorksheetWays({
  sessionId,
  nickname,
  isClass,
}: {
  sessionId: string;
  nickname: string;
  isClass: boolean;
}) {
  return (
    <div className="mb-4 rounded-2xl border-[3px] border-pop-night bg-pop-cream p-4 print:hidden">
      <p className="text-sm text-pop-night/80">
        {isClass
          ? "A class works on paper. Print the worksheet, with the answer key on its own sheet."
          : `${nickname} can do this on the screen or on paper. On the screen, typed answers are marked for you and you go over it together at the end. On paper, you record how it went below.`}
      </p>
      <div className="mt-3 grid gap-2 sm:flex">
        {!isClass && (
          <Link
            href={`/practice/${sessionId}`}
            className="inline-flex min-h-[48px] items-center justify-center rounded-full border-[3px] border-pop-night bg-pop-pink px-5 py-2 text-sm font-semibold text-pop-night shadow-pop-sm hover:bg-pop-yellow"
          >
            Do it on screen
          </Link>
        )}
        <Link
          href={`/print/${sessionId}`}
          className="inline-flex min-h-[48px] items-center justify-center rounded-full border-[3px] border-pop-night bg-pop-yellow px-5 py-2 text-sm font-semibold text-pop-night hover:bg-pop-cyan"
        >
          Print it
        </Link>
      </div>
    </div>
  );
}
