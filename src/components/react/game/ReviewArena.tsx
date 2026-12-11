import { useEffect, useMemo, useRef, useState } from 'react';
import { cx } from '@/components/react/cx';
import { dispatch, getState } from '@/lib/game/store';
import { dueCards } from '@/lib/game/engine';
import { play, buzz } from '@/lib/game/sfx';
import { burst } from '@/lib/game/fx';
import { gs } from '@/lib/game/strings';
import type { ReviewQuestion } from '@/lib/game/types';

const BLITZ_SECONDS = 60;
const REVIEW_BATCH = 12;

function shuffled<T>(arr: T[]): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

interface Item {
  key: string;
  q: ReviewQuestion;
  order: number[];
}

export interface ReviewArenaProps {
  lang: string;
  mode: 'review' | 'blitz';
  onClose: () => void;
}

/**
 * Spaced-repetition review (FSRS, via ts-fsrs) and a 60-second blitz over the
 * questions the learner has already met. Reviews refill hearts.
 */
export function ReviewArena({ lang, mode, onClose }: ReviewArenaProps) {
  const t = gs(lang);
  const [round, setRound] = useState(0);
  const items = useMemo<Item[]>(() => {
    const s = getState();
    const keys = mode === 'review' ? dueCards(s, Date.now()).slice(0, REVIEW_BATCH) : shuffled(Object.keys(s.deck));
    return keys
      .filter((k) => s.deck[k])
      .map((k) => ({ key: k, q: s.deck[k].q, order: shuffled(s.deck[k].q.options.map((_, i) => i)) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, round]);

  const [i, setI] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const [checked, setChecked] = useState(false);
  const [score, setScore] = useState(0);
  const [done, setDone] = useState(false);
  const [left, setLeft] = useState(BLITZ_SECONDS);
  const [streak, setStreak] = useState(0);
  const boxRef = useRef<HTMLDivElement>(null);
  const item = items[i % Math.max(1, items.length)];

  useEffect(() => {
    if (mode !== 'blitz' || done) return;
    const id = window.setInterval(() => setLeft((l) => l - 1), 1000);
    return () => window.clearInterval(id);
  }, [mode, done, round]);

  useEffect(() => {
    if (mode === 'blitz' && left <= 0 && !done) {
      setDone(true);
      dispatch({ type: 'blitz', score }, boxRef.current);
      if (score >= 5) burst('big');
    }
  }, [left, mode, done, score]);

  const restart = () => {
    setRound((r) => r + 1);
    setI(0);
    setPicked(null);
    setChecked(false);
    setScore(0);
    setDone(false);
    setLeft(BLITZ_SECONDS);
    setStreak(0);
  };

  if (!item) {
    return (
      <div className="flex flex-col items-center gap-4 py-6 text-center">
        <p className="text-4xl" aria-hidden>
          🌱
        </p>
        <p className="text-ink-600">{mode === 'review' ? t.reviewNone : t.blitzNeed}</p>
        <button type="button" onClick={onClose} className="brutal-btn bg-surface px-5 py-2.5 text-ink-700 hover:bg-ink-100">
          {t.close}
        </button>
      </div>
    );
  }

  const isRight = (choice: number) => item.q.correct.includes(choice) && item.q.correct.length === 1;

  const answer = (choice: number) => {
    if (checked || done) return;
    setPicked(choice);
    const ok = isRight(choice);
    if (mode === 'blitz') {
      if (ok) {
        setScore((s) => s + 1);
        setStreak((s) => s + 1);
        play('correct', 1 + Math.min(0.8, streak * 0.06));
      } else {
        setStreak(0);
        play('wrong');
        buzz(30);
      }
      setChecked(true);
      window.setTimeout(() => {
        setI((n) => n + 1);
        setPicked(null);
        setChecked(false);
      }, ok ? 280 : 700);
      return;
    }
    setChecked(true);
    if (ok) {
      setScore((s) => s + 1);
      play('correct');
    } else {
      play('wrong');
      buzz([30, 40, 30]);
    }
    dispatch({ type: 'review', key: item.key, correct: ok }, boxRef.current);
  };

  const next = () => {
    if (i + 1 >= items.length) {
      setDone(true);
      if (score >= Math.ceil(items.length * 0.8)) burst('side');
      return;
    }
    setI((n) => n + 1);
    setPicked(null);
    setChecked(false);
  };

  if (done) {
    const total = mode === 'review' ? items.length : undefined;
    return (
      <div className="flex flex-col items-center gap-4 py-4 text-center">
        <p className="text-5xl" aria-hidden>
          {mode === 'blitz' ? '⏱️' : '🧠'}
        </p>
        <h3 className="font-display text-2xl font-bold text-ink-900">{t.sessionDone}</h3>
        <p className="font-display text-4xl font-black tabular-nums text-brand-600">
          {score}
          {total !== undefined && <span className="text-xl text-ink-400"> / {total}</span>}
        </p>
        {mode === 'blitz' && <p className="text-sm text-ink-500">{t.blitzBest(getState().stats.blitzBest)}</p>}
        <div className="flex gap-2">
          {mode === 'blitz' && (
            <button type="button" onClick={restart} className="brutal-btn bg-brand-600 px-5 py-2.5 text-white hover:bg-brand-700">
              {t.again}
            </button>
          )}
          <button type="button" onClick={onClose} className="brutal-btn bg-surface px-5 py-2.5 text-ink-700 hover:bg-ink-100">
            {t.close}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div ref={boxRef} className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3 text-sm font-semibold text-ink-500">
        {mode === 'blitz' ? (
          <>
            <span className={cx('tabular-nums', left <= 10 && 'text-[color:var(--color-danger)]')}>⏱️ {left}s</span>
            <span className="tabular-nums">
              {t.score}: {score}
            </span>
          </>
        ) : (
          <>
            <span className="tabular-nums">
              {i + 1} / {items.length}
            </span>
            <span className="tabular-nums">✓ {score}</span>
          </>
        )}
      </div>
      {mode === 'blitz' && (
        <div className="h-2 overflow-hidden rounded-full bg-ink-100">
          <div className="h-full rounded-full bg-brand-500 transition-all duration-1000 ease-linear" style={{ width: `${(left / BLITZ_SECONDS) * 100}%` }} />
        </div>
      )}
      <p key={item.key + i} className="game-card-in font-display text-lg font-semibold text-ink-900">
        {item.q.question}
      </p>
      <div className="flex flex-col gap-2">
        {item.order.map((choice) => {
          const right = item.q.correct.includes(choice);
          const state = !checked ? 'idle' : right ? 'right' : picked === choice ? 'wrong' : 'idle';
          return (
            <button
              key={choice}
              type="button"
              onClick={() => answer(choice)}
              disabled={checked && mode === 'review'}
              className={cx(
                'brutal rounded-xl px-4 py-3 text-left text-sm transition-colors',
                state === 'idle' && 'bg-surface text-ink-800 hover:bg-brand-50',
                state === 'right' && 'border-[color:var(--color-success)] bg-[color:var(--color-success)]/10 text-ink-900',
                state === 'wrong' && 'game-shake border-[color:var(--color-danger)] bg-[color:var(--color-danger)]/10 text-ink-900',
              )}
            >
              {item.q.options[choice]}
            </button>
          );
        })}
      </div>
      {mode === 'review' && checked && (
        <div className="game-card-in flex flex-col gap-3">
          <p className={cx('font-semibold', picked !== null && isRight(picked) ? 'text-[color:var(--color-success)]' : 'text-[color:var(--color-danger)]')}>
            {picked !== null && isRight(picked) ? t.correct : t.incorrect}
          </p>
          {item.q.explanation && <p className="rounded-xl bg-brand-50 p-3 text-sm text-ink-700">{item.q.explanation}</p>}
          <a href={item.q.href} className="text-xs text-ink-500 underline underline-offset-2 hover:text-ink-700">
            {t.fromLesson}
          </a>
          <button type="button" onClick={next} className="brutal-btn bg-brand-600 px-5 py-3 font-display text-white hover:bg-brand-700">
            {t.next} →
          </button>
        </div>
      )}
    </div>
  );
}

export default ReviewArena;
