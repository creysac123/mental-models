import { useCallback, useEffect, useRef, useState } from 'react';
import { cx } from '@/components/react/cx';
import { ANSWER_EVENT, GAME_EVENT, emitGame } from '@/lib/game/bus';
import { dispatch, getState, subscribe } from '@/lib/game/store';
import { setLessonFinished } from '@/lib/progress';
import { gs } from '@/lib/game/strings';

/** Islands that ask the learner something: a card holding one is gated. */
const QUIZ_EXPORTS = new Set(['MCQ', 'Quiz', 'FillBlank', 'Categorize', 'MatchConcepts', 'FinalExam']);
const WPM = 220;
const MIN_DWELL_MS = 3000;

interface Card {
  nodes: HTMLElement[];
  gate: 'none' | 'answer' | 'exam';
  words: number;
}

function exportOf(el: Element): string | null {
  if (el.tagName === 'ASTRO-ISLAND') return el.getAttribute('component-export');
  const inner = el.querySelector('astro-island');
  return inner ? inner.getAttribute('component-export') : null;
}

function wordsIn(el: Element): number {
  return (el.textContent ?? '').trim().split(/\s+/).filter(Boolean).length;
}

/**
 * Split a rendered lesson into bite-sized cards: a new card at every heading,
 * a break after every question, and long runs of prose split into chunks.
 * Works on any lesson without touching its MDX.
 */
export function buildCards(article: HTMLElement): Card[] {
  const cards: Card[] = [];
  let cur: Card = { nodes: [], gate: 'none', words: 0 };
  let weight = 0;
  const onlyHeadings = () => cur.nodes.every((n) => /^H[1-4]$/.test(n.tagName));
  const push = () => {
    if (cur.nodes.length) cards.push(cur);
    cur = { nodes: [], gate: 'none', words: 0 };
    weight = 0;
  };

  for (const child of Array.from(article.children) as HTMLElement[]) {
    if (child.tagName === 'SCRIPT' || child.tagName === 'STYLE') continue;
    const tag = child.tagName;
    const isHeading = tag === 'H2' || tag === 'H3';
    const exp = exportOf(child);
    const isQuiz = exp !== null && QUIZ_EXPORTS.has(exp);
    const isIsland = tag === 'ASTRO-ISLAND' || exp !== null;
    const words = wordsIn(child);

    if (isHeading && cur.nodes.length && !onlyHeadings()) push();
    else if (!isHeading && weight >= 4 && !onlyHeadings()) push();

    cur.nodes.push(child);
    cur.words += isIsland ? 0 : words;
    if (!isHeading) {
      weight += isIsland ? 2 : tag === 'TABLE' || tag === 'PRE' || tag === 'DETAILS' ? 2 : words > 70 ? 2 : 1;
    }
    if (isQuiz) {
      cur.gate = exp === 'FinalExam' ? 'exam' : 'answer';
      push();
    }
  }
  push();
  return cards;
}

function storageGet(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}
function storageSet(key: string, value: string | null) {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // ignore
  }
}

export interface LessonCardsProps {
  lang: string;
  topic: string;
  lesson: string;
}

/**
 * Card mode: one idea per screen, a progress bar, a big Continue button, and
 * questions that must be answered before moving on. Toggle back to the full
 * page any time.
 */
export function LessonCards({ lang, topic, lesson }: LessonCardsProps) {
  const t = gs(lang);
  const key = `${topic}/${lesson}`;
  const posKey = `mm:cardpos:${key}`;
  const cardsRef = useRef<Card[]>([]);
  const [count, setCount] = useState(0);
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [idx, setIdx] = useState(0);
  const [answered, setAnswered] = useState<Set<number>>(() => new Set());
  const [nudge, setNudge] = useState(false);
  const [sound, setSound] = useState(true);
  const shownAt = useRef(Date.now());
  const continueRef = useRef<HTMLButtonElement>(null);
  const firstPaint = useRef(true);

  // Build once.
  useEffect(() => {
    const article = document.querySelector<HTMLElement>('[data-lesson-body]');
    if (!article) return;
    const cards = buildCards(article);
    cardsRef.current = cards;
    setCount(cards.length);
    const saved = Number(storageGet(posKey));
    if (Number.isFinite(saved) && saved > 0 && saved < cards.length) setIdx(saved);
    const st = getState();
    setEnabled(st.settings.cardMode && cards.length > 1);
    setSound(st.settings.sound);
    const unsub = subscribe((s) => setSound(s.settings.sound));

    const cardOf = (target: EventTarget | null): number => {
      if (!(target instanceof Node)) return -1;
      return cardsRef.current.findIndex((c) => c.nodes.some((n) => n.contains(target)));
    };
    const onAnswer = (e: Event) => {
      const i = cardOf(e.target);
      if (i < 0 || cardsRef.current[i].gate !== 'answer') return;
      setAnswered((prev) => new Set(prev).add(i));
    };
    const onGame = (e: Event) => {
      const d = (e as CustomEvent<{ type?: string }>).detail;
      if (d?.type !== 'exam') return;
      const i = cardOf(e.target);
      if (i >= 0) setAnswered((prev) => new Set(prev).add(i));
    };
    article.addEventListener(ANSWER_EVENT, onAnswer);
    article.addEventListener(GAME_EVENT, onGame);
    return () => {
      unsub();
      article.removeEventListener(ANSWER_EVENT, onAnswer);
      article.removeEventListener(GAME_EVENT, onGame);
    };
  }, [posKey]);

  // Apply visibility whenever the mode or the card changes.
  useEffect(() => {
    if (enabled === null) return;
    const cards = cardsRef.current;
    document.body.classList.toggle('game-cardmode', enabled);
    document.body.classList.toggle('game-cardmode-deep', enabled && idx > 0);
    cards.forEach((c, i) => {
      for (const n of c.nodes) {
        n.classList.toggle('game-card-hidden', enabled && i !== idx);
        n.classList.remove('game-card-in');
      }
    });
    if (enabled) {
      const current = cards[idx];
      if (current) {
        for (const n of current.nodes) {
          void n.offsetWidth;
          n.classList.add('game-card-in');
        }
        shownAt.current = Date.now();
        storageSet(posKey, String(idx));
        if (!firstPaint.current) {
          const top = current.nodes[0].getBoundingClientRect().top + window.scrollY - 150;
          window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
        }
      }
    }
    firstPaint.current = false;
  }, [enabled, idx, posKey]);

  // Leaving the page with card mode off must not leave content hidden.
  useEffect(
    () => () => {
      document.body.classList.remove('game-cardmode', 'game-cardmode-deep');
    },
    [],
  );

  const card = cardsRef.current[idx];
  const isLast = idx === count - 1;
  const locked = !!card && card.gate !== 'none' && !answered.has(idx);

  const goNext = useCallback(() => {
    if (!card) return;
    if (locked) {
      setNudge(true);
      window.setTimeout(() => setNudge(false), 700);
      const q = card.nodes.find((n) => exportOf(n));
      q?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    const dwell = Date.now() - shownAt.current;
    if (dwell >= MIN_DWELL_MS) emitGame({ type: 'card', key: `${key}#${idx}` }, continueRef.current);
    if (isLast) {
      setLessonFinished(topic, lesson, true);
      storageSet(posKey, null);
      emitGame({ type: 'lessonComplete' }, continueRef.current);
      return;
    }
    setIdx((i) => Math.min(count - 1, i + 1));
  }, [card, locked, key, idx, isLast, topic, lesson, posKey, count]);

  const goBack = useCallback(() => setIdx((i) => Math.max(0, i - 1)), []);

  // Keyboard: → / Enter continue, ← back (not while typing or on a control).
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement as HTMLElement | null;
      const typing = el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT|BUTTON|A)$/.test(el.tagName));
      if (e.key === 'ArrowRight' && !typing) {
        e.preventDefault();
        goNext();
      } else if (e.key === 'ArrowLeft' && !typing) {
        e.preventDefault();
        goBack();
      } else if (e.key === 'Enter' && (!el || el === document.body)) {
        e.preventDefault();
        goNext();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [enabled, goNext, goBack]);

  const setMode = (on: boolean) => {
    dispatch({ type: 'settings', patch: { cardMode: on } });
    setEnabled(on);
  };

  if (enabled === null || count <= 1) return null;

  if (!enabled) {
    return (
      <button
        type="button"
        onClick={() => setMode(true)}
        className="brutal-btn fixed bottom-4 right-4 z-40 flex items-center gap-2 bg-brand-600 px-4 py-3 text-sm text-white shadow-xl hover:bg-brand-700"
      >
        <span aria-hidden>🃏</span> {t.cardMode}
      </button>
    );
  }

  const remainingWords = cardsRef.current.slice(idx).reduce((a, c) => a + c.words, 0);
  const remainingQuiz = cardsRef.current.slice(idx).filter((c) => c.gate !== 'none').length;
  const secsLeft = Math.round((remainingWords / WPM) * 60 + remainingQuiz * 20);
  const segmented = count <= 24;

  return (
    <>
      {/* Top: progress */}
      <div className="sticky top-16 z-30 -mx-4 mb-6 bg-surface/95 px-4 py-3 backdrop-blur sm:top-20 sm:-mx-6 sm:px-6">
        <div className="mx-auto flex max-w-3xl items-center gap-3">
          <button
            type="button"
            onClick={() => setMode(false)}
            className="shrink-0 rounded-pill px-2 py-1 text-xs font-semibold text-ink-500 hover:bg-surface-sunken hover:text-ink-800"
            title={t.fullPage}
          >
            📄 <span className="hidden sm:inline">{t.fullPage}</span>
          </button>
          <div
            className="flex h-3 flex-1 gap-1"
            role="progressbar"
            aria-valuemin={1}
            aria-valuemax={count}
            aria-valuenow={idx + 1}
            aria-label={t.cardOf(idx + 1, count)}
          >
            {segmented ? (
              cardsRef.current.map((c, i) => (
                <span
                  key={i}
                  className={cx(
                    'h-full flex-1 rounded-full transition-colors duration-300',
                    i < idx && 'bg-brand-500',
                    i === idx && 'bg-brand-300',
                    i > idx && (c.gate !== 'none' ? 'bg-accent-300/60' : 'bg-ink-200'),
                  )}
                />
              ))
            ) : (
              <span className="h-full w-full overflow-hidden rounded-full bg-ink-200">
                <span className="block h-full rounded-full bg-brand-500 transition-all duration-500" style={{ width: `${((idx + 1) / count) * 100}%` }} />
              </span>
            )}
          </div>
          <span className="shrink-0 text-xs font-semibold tabular-nums text-ink-500">
            {idx + 1}/{count} · {t.secs(secsLeft)}
          </span>
          <button
            type="button"
            onClick={() => dispatch({ type: 'settings', patch: { sound: !sound } })}
            aria-label={sound ? t.soundOn : t.soundOff}
            aria-pressed={sound}
            className="shrink-0 rounded-pill px-1.5 py-1 text-sm hover:bg-surface-sunken sm:hidden"
          >
            <span aria-hidden>{sound ? '🔊' : '🔇'}</span>
          </button>
        </div>
      </div>

      {/* Bottom: actions */}
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-edge bg-surface/95 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur">
        <div className="mx-auto flex max-w-3xl items-center gap-3">
          <button
            type="button"
            onClick={goBack}
            disabled={idx === 0}
            aria-label={t.back}
            className="brutal-btn grid h-12 w-12 shrink-0 place-items-center bg-surface text-lg text-ink-700 hover:bg-ink-100 disabled:opacity-30"
          >
            ←
          </button>
          <button
            ref={continueRef}
            type="button"
            onClick={goNext}
            aria-disabled={locked}
            className={cx(
              'brutal-btn h-12 flex-1 font-display text-base font-bold transition-colors',
              locked ? 'bg-ink-200 text-ink-500' : isLast ? 'bg-[color:var(--color-success)] text-white hover:brightness-110' : 'bg-brand-600 text-white hover:bg-brand-700',
              nudge && 'game-shake',
            )}
          >
            {locked ? `🔒 ${t.answerFirst}` : isLast ? `🏁 ${t.finish}` : `${t.continue} →`}
          </button>
        </div>
        {idx === 0 && <p className="mx-auto mt-1 hidden max-w-3xl text-center text-xs text-ink-400 sm:block">{t.keysHint}</p>}
      </div>
    </>
  );
}

export default LessonCards;
