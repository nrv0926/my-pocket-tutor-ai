import type { SessionInputType } from "@/types/session";

/**
 * How the adult is telling us what this session is for.
 *
 * Two of the three modes are diagnostic — she describes something and we
 * work out what is underneath it. The third is not: she already knows what
 * to teach, picked it from the curriculum, and has nothing to write. That
 * one is why the text box below can be empty.
 */
export interface SessionMode {
  id: SessionInputType;
  title: string;
  desc: string;
  /** Label above the text box, which changes with what the box is for. */
  label: string;
  placeholder: string;
}

export const SESSION_MODES: SessionMode[] = [
  {
    id: "description",
    title: "My own words",
    desc: "Tell us what's going on in plain English.",
    label: "What's going on?",
    placeholder: "e.g. He freezes when subtraction has borrowing.",
  },
  {
    id: "paste",
    title: "Report card",
    desc: "A sentence or two from the term report works.",
    label: "Paste what the report card says",
    placeholder: "e.g. Reads grade-level texts but is hesitant with multisyllabic words...",
  },
  {
    id: "plan",
    title: "Curriculum",
    desc: "Pick what to teach. Nothing to write.",
    label: "Anything else we should know? (optional)",
    placeholder: "Optional. e.g. Third period, twenty minutes, no printer today.",
  },
];

export function sessionMode(id: SessionInputType): SessionMode {
  return SESSION_MODES.find((m) => m.id === id) ?? SESSION_MODES[0];
}
