/**
 * The tiny, dependency-free hook every exercise island calls. It only fires a
 * bubbling DOM event, so exercise bundles stay small and the card-mode
 * controller can see which card an answer came from. `GameRoot` listens on
 * `window`, adds page context (topic/lesson) and runs the engine.
 */

export const ANSWER_EVENT = 'mm:answer';
export const GAME_EVENT = 'mm:game';

export interface AnswerDetail {
  /** Exercise type: mcq, fill, categorize, match, exam. */
  kind: string;
  /** Stable id for this question within the page (e.g. hash of its text). */
  id: string;
  correct: boolean;
  pretest?: boolean;
  /** For MCQs: the content needed to replay it as a spaced-repetition card. */
  mcq?: { question: string; options: string[]; correct: number[]; explanation?: string };
}

/** Report an answer from an exercise. `el` is any element inside the exercise. */
export function reportAnswer(el: Element | null, detail: AnswerDetail): void {
  if (typeof window === 'undefined') return;
  const target: EventTarget = el ?? window;
  target.dispatchEvent(new CustomEvent<AnswerDetail>(ANSWER_EVENT, { detail, bubbles: true }));
}

/** Send any other game event (lesson complete, exam, reflection…). */
export function emitGame(detail: Record<string, unknown>, el?: Element | null): void {
  if (typeof window === 'undefined') return;
  const target: EventTarget = el ?? window;
  target.dispatchEvent(new CustomEvent(GAME_EVENT, { detail, bubbles: true }));
}
