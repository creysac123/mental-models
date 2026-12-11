import { useEffect, useRef, useState } from 'react';
import { cx } from '@/components/react/cx';
import { dispatch, getState, subscribe } from '@/lib/game/store';
import { dayKey, nextHeartIn } from '@/lib/game/engine';
import { levelProgress, MAX_HEARTS } from '@/lib/game/rules';
import { gs } from '@/lib/game/strings';
import type { GameState } from '@/lib/game/types';

function mmss(ms: number): string {
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/**
 * Compact always-visible status bar in the site header: streak, hearts, gems,
 * level ring, 2× boost timer and the sound toggle. Pulses when values change.
 */
export function GameHUD({ lang }: { lang: string }) {
  const t = gs(lang);
  const [s, setS] = useState<GameState | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [pulse, setPulse] = useState<string | null>(null);
  const prev = useRef<GameState | null>(null);

  useEffect(() => {
    setS(getState());
    prev.current = getState();
    const unsub = subscribe((next) => {
      const p = prev.current;
      if (p) {
        if (next.xp !== p.xp) setPulse('xp');
        else if (next.hearts !== p.hearts) setPulse('hearts');
        else if (next.gems !== p.gems) setPulse('gems');
        else if (next.streak.current !== p.streak.current) setPulse('streak');
      }
      prev.current = next;
      setS(next);
    });
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => {
      unsub();
      window.clearInterval(id);
    };
  }, []);

  useEffect(() => {
    if (!pulse) return;
    const id = window.setTimeout(() => setPulse(null), 500);
    return () => window.clearTimeout(id);
  }, [pulse]);

  const hub = lang === 'es' ? '/es/play' : '/play';

  if (!s) {
    return <span aria-hidden className="inline-block h-9 w-28 rounded-pill bg-ink-100/60 sm:w-56" />;
  }

  const lp = levelProgress(s.xp);
  const doneToday = s.streak.lastDay === dayKey(now);
  const boostLeft = s.boostUntil - now;
  const heartWait = nextHeartIn(s, now);
  const R = 15;
  const C = 2 * Math.PI * R;

  return (
    <div className="flex items-center gap-1 sm:gap-1.5">
      <a
        href={hub}
        aria-label={t.openHub}
        className="flex min-h-11 items-center gap-1 rounded-pill px-1.5 font-display text-sm font-bold text-ink-800 transition-colors hover:bg-surface-sunken sm:gap-2 sm:px-2"
      >
        <span
          title={t.streakDays(s.streak.current)}
          className={cx('flex items-center gap-0.5 tabular-nums', pulse === 'streak' && 'game-pop')}
        >
          <span aria-hidden className={cx(doneToday ? 'game-flame' : 'opacity-40 grayscale')}>
            🔥
          </span>
          {s.streak.current}
        </span>
        <span
          title={s.hearts >= MAX_HEARTS ? t.heartFull : t.heartNext(mmss(heartWait))}
          className={cx('flex items-center gap-0.5 tabular-nums', pulse === 'hearts' && 'game-shake', s.hearts === 0 && 'text-[color:var(--color-danger)]')}
        >
          <span aria-hidden>❤️</span>
          {s.hearts}
        </span>
        <span title={t.gems} className={cx('hidden items-center gap-0.5 tabular-nums sm:flex', pulse === 'gems' && 'game-pop')}>
          <span aria-hidden>💎</span>
          {s.gems}
        </span>
        <span title={`${t.level} ${lp.level} · ${lp.into}/${lp.span} XP`} className={cx('relative grid h-9 w-9 place-items-center', pulse === 'xp' && 'game-pop')}>
          <svg viewBox="0 0 36 36" className="absolute inset-0 -rotate-90" aria-hidden>
            <circle cx="18" cy="18" r={R} fill="none" stroke="var(--color-ink-200)" strokeWidth="3.5" />
            <circle
              cx="18"
              cy="18"
              r={R}
              fill="none"
              stroke="var(--color-brand-500)"
              strokeWidth="3.5"
              strokeLinecap="round"
              strokeDasharray={C}
              strokeDashoffset={C * (1 - lp.pct / 100)}
              style={{ transition: 'stroke-dashoffset 0.6s cubic-bezier(0.16,1,0.3,1)' }}
            />
          </svg>
          <span className="relative text-xs">{lp.level}</span>
        </span>
        {boostLeft > 0 && (
          <span className="hidden rounded-pill bg-amber-100 px-2 py-0.5 text-xs text-amber-900 sm:inline">
            {t.boostActive} {mmss(boostLeft)}
          </span>
        )}
        {s.chests > 0 && (
          <span className="game-wobble hidden text-base sm:inline" aria-label={t.chestsWaiting(s.chests)}>
            🎁
          </span>
        )}
      </a>
      <a
        href={hub}
        className="flex min-h-11 items-center gap-1 rounded-pill bg-ink-900 px-3 font-display text-sm font-bold uppercase tracking-wide text-amber-300 transition-colors hover:bg-ink-800"
        title={t.playGameLong}
      >
        <span aria-hidden>⚔️</span>
        <span className="hidden sm:inline">{t.playGame}</span>
        <span className="sr-only sm:hidden">{t.playGameLong}</span>
      </a>
      <button
        type="button"
        onClick={() => dispatch({ type: 'settings', patch: { sound: !s.settings.sound } })}
        aria-label={s.settings.sound ? t.soundOn : t.soundOff}
        aria-pressed={s.settings.sound}
        title={s.settings.sound ? t.soundOn : t.soundOff}
        className="hidden min-h-11 min-w-11 place-items-center rounded-pill text-base text-ink-600 hover:bg-surface-sunken sm:grid"
      >
        <span aria-hidden>{s.settings.sound ? '🔊' : '🔇'}</span>
      </button>
    </div>
  );
}

export default GameHUD;
