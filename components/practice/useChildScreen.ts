"use client";

import { useEffect, useRef, type RefObject } from "react";

/**
 * While a child is holding the device, the practice screen is the only
 * thing there is.
 *
 * Covering the site menu is not enough: a covered link can still be reached
 * with a keyboard, and the browser's Back button goes straight to the
 * adult's plan with its answer key. So for as long as `active` is true:
 *
 *   · everything else on the page is inert — not focusable, not clickable,
 *     not read out;
 *   · the page behind does not scroll;
 *   · Back asks the grown-up whether to leave instead of leaving.
 *
 * None of this is a lock. It turns accidents into questions.
 */
export function useChildScreen(root: RefObject<HTMLElement>, active: boolean, onBack: () => void): void {
  const back = useRef(onBack);
  back.current = onBack;

  useEffect(() => {
    if (!active) return;

    const outside = Array.from(document.body.children).filter(
      (el): el is HTMLElement =>
        el instanceof HTMLElement &&
        ["A", "HEADER", "FOOTER", "NAV", "ASIDE"].includes(el.tagName) &&
        !el.contains(root.current),
    );
    const before = outside.map((el) => el.inert);
    outside.forEach((el) => {
      el.inert = true;
    });
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      outside.forEach((el, i) => {
        el.inert = before[i];
      });
      document.body.style.overflow = overflow;
    };
  }, [active, root]);

  useEffect(() => {
    if (!active) return;

    // An extra history entry for this same page, so the first Back lands
    // here and can be answered with a question.
    const hold = () => window.history.pushState({ practice: true }, "", window.location.href);
    hold();
    const onPop = () => {
      hold();
      back.current();
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [active]);
}
