import { useState } from 'react';
import { cx } from '@/components/react/cx';
import { dispatch, getState } from '@/lib/game/store';
import { CHEST_ODDS } from '@/lib/game/rules';
import { gs } from '@/lib/game/strings';
import type { ChestRarity, Reward } from '@/lib/game/types';

const RARITY_STYLE: Record<ChestRarity, string> = {
  common: 'bg-ink-100 text-ink-800',
  rare: 'bg-sky-100 text-sky-900',
  epic: 'bg-violet-100 text-violet-900',
  legendary: 'bg-amber-200 text-amber-950',
};

export interface ChestProps {
  lang: string;
  className?: string;
  onOpened?: () => void;
}

/**
 * A mystery chest with published odds (an idea from Gami.Fied's mystery
 * boxes). Tap → wobble → reveal the rarity and prize.
 */
export function Chest({ lang, className, onOpened }: ChestProps) {
  const t = gs(lang);
  const [phase, setPhase] = useState<'closed' | 'opening' | 'open'>('closed');
  const [prize, setPrize] = useState<Extract<Reward, { type: 'chest' }> | null>(null);
  const [showOdds, setShowOdds] = useState(false);

  const open = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (phase !== 'closed' || getState().chests <= 0) return;
    const anchor = e.currentTarget;
    setPhase('opening');
    window.setTimeout(() => {
      const rewards = dispatch({ type: 'openChest' }, anchor);
      const got = rewards.find((r): r is Extract<Reward, { type: 'chest' }> => r.type === 'chest');
      setPrize(got ?? null);
      setPhase('open');
      onOpened?.();
    }, 700);
  };

  return (
    <div className={cx('flex flex-col items-center gap-3 text-center', className)}>
      {phase !== 'open' ? (
        <button
          type="button"
          onClick={open}
          aria-label={t.openChest}
          className={cx(
            'grid h-24 w-24 place-items-center rounded-3xl bg-brand-100 text-6xl transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500',
            phase === 'opening' ? 'game-wobble' : 'game-glow',
          )}
        >
          <span aria-hidden>🎁</span>
        </button>
      ) : (
        prize && (
          <div className="game-pop flex flex-col items-center gap-2" aria-live="polite">
            <span className={cx('rounded-pill px-3 py-1 font-display text-xs font-bold uppercase tracking-wide', RARITY_STYLE[prize.rarity])}>
              {t.rarity[prize.rarity]}
            </span>
            <p className="font-display text-2xl font-bold text-ink-900">+{prize.gems} 💎</p>
            {prize.xp > 0 && <p className="text-sm font-semibold text-brand-700">+{prize.xp} XP</p>}
            {prize.extra === 'freeze' && <p className="text-sm text-ink-700">🧊 {t.chestFreeze}</p>}
            {prize.extra === 'hearts' && <p className="text-sm text-ink-700">❤️ {t.chestHearts}</p>}
          </div>
        )
      )}
      {phase === 'closed' && <p className="text-sm font-medium text-ink-600">{t.tapToOpen}</p>}
      <button
        type="button"
        onClick={() => setShowOdds((v) => !v)}
        className="text-xs text-ink-500 underline decoration-dotted underline-offset-2 hover:text-ink-700"
        aria-expanded={showOdds}
      >
        {t.odds}
      </button>
      {showOdds && (
        <ul className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs text-ink-600">
          {CHEST_ODDS.map((o) => (
            <li key={o.rarity} className="flex justify-between gap-3">
              <span>{t.rarity[o.rarity]}</span>
              <span className="tabular-nums">{Math.round(o.p * 100)}%</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default Chest;
