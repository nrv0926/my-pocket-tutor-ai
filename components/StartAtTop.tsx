"use client";

import { useEffect } from "react";

/**
 * A page reached from a form further down the last one keeps that scroll
 * offset when its own top is still in view, which leaves its first lines
 * under the sticky header. Start at the top unless a #section was asked for.
 */
export default function StartAtTop() {
  useEffect(() => {
    if (!window.location.hash) window.scrollTo(0, 0);
  }, []);
  return null;
}
