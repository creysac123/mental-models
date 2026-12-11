/**
 * After the match: placement, rank points, the question that took you out
 * (with its explanation and a link to the lesson), everything you missed,
 * and the one big button that starts the next drop.
 */
import { useEffect, useMemo, useState } from 'react';
import { MODES } from '@/lib/royale/config';
import { rankOf, type MatchOutcome } from '@/lib/royale/profile';
import { rs } from '@/lib/royale/strings';
import { play } from '@/lib/game/sfx';
import { RankBadge, cls, fmtTime } from '@/components/react/royale/ui';
import type { QuestionBank } from '@/lib/royale/bank';
import type { MatchState, TopicMeta } from '@/lib/royale/types';

export interface ResultsProps {
  lang: string;
  s: MatchState;
  outcome: MatchOutcome;
  bank: QuestionBank;
  topics: Record<string, TopicMeta>;
  rpBefore: number;
  seconds: number;
  onAgain: () => void;
  onLobby: () => void;
}

export function Results({ lang, s, outcome, bank, topics, rpBefore, seconds, onAgain, onLobby }: ResultsProps) {
  const t = rs(lang);
  const won = s.stage.k === 'over' && s.stage.won;
  const players = MODES[s.mode].players;
  const placement = s.placement ?? players;
  const answers = s.log.length;
  const correct = s.log.filter((l) => l.correct).length;
  const [rpShown, setRpShown] = useState(rpBefore);

  useEffect(() => {
    const target = outcome.profile.rp;
    const start = performance.now();
    const from = rpBefore;
    let raf = 0;
    const tick = () => {
      const p = Math.min(1, (performance.now() - start) / 1400);
      setRpShown(Math.round(from + (target - from) * (1 - Math.pow(1 - p, 3))));
      if (p < 1) raf = requestAnimationFrame(tick);
      else if (outcome.promoted) play('level');
    };
    const delay = window.setTimeout(() => {
      raf = requestAnimationFrame(tick);
    }, 500);
    return () => {
      window.clearTimeout(delay);
      cancelAnimationFrame(raf);
    };
  }, [outcome, rpBefore]);

  const lessonHref = (slug: string, lesson: string) => topics[slug]?.lessons.find((l) => l.slug === lesson)?.href ?? topics[slug]?.href;

  const killer = s.killer;
  const killerBot = killer && killer.bot >= 0 ? s.bots[killer.bot] : null;
  const killerWeapon = killerBot ? topics[killerBot.weapon] : null;
  const deathQ = killer?.qi !== null && killer?.qi !== undefined ? bank.qs[killer.qi] : null;
  const deathLog = deathQ ? [...s.log].reverse().find((l) => l.qi === killer!.qi) : null;

  const missed = useMemo(() => {
    const seen = new Set<number>();
    return s.log
      .filter((l) => !l.correct && l.qi !== killer?.qi && !seen.has(l.qi) && seen.add(l.qi))
      .map((l) => ({ l, q: bank.qs[l.qi] }))
      .filter((x) => x.q);
  }, [s.log, bank, killer]);

  const b = outcome.breakdown;
  // Rapid pays half; show that as its own row so the rows always add up to the total.
  const rapidCut = outcome.rp - b.entry - (b.placement + b.kills + b.firstWin);
  const rows: [string, number][] = [
    [t.rpRows.placement, b.placement],
    [t.rpRows.kills, b.kills],
    ...(b.firstWin ? ([[t.rpRows.firstWin, b.firstWin]] as [string, number][]) : []),
    ...(rapidCut ? ([[t.rpRows.rapid, rapidCut]] as [string, number][]) : []),
    ...(b.entry ? ([[t.rpRows.entry, b.entry]] as [string, number][]) : []),
  ];

  return (
    <div className="h-full overflow-y-auto">
      <div className="relative mx-auto flex max-w-2xl flex-col gap-4 px-4 pb-28 pt-6">
        {/* Headline */}
        <div className="relative overflow-hidden rounded-3xl border border-slate-700/50 bg-slate-950/70 p-5 text-center">
          {won && <div className="lms-rays pointer-events-none absolute left-1/2 top-1/2 h-[220%] w-[220%] -translate-x-1/2 -translate-y-1/2 opacity-60" />}
          <div className="relative">
            <div className={cls('lms-display text-5xl uppercase sm:text-7xl', won ? 'text-amber-300' : 'text-slate-100')} style={won ? { textShadow: '0 0 40px rgb(251 191 36 / 0.7)' } : undefined}>
              {won ? t.victory : t.place(placement, players)}
            </div>
            {!won && (
              <div className="mt-1 text-sm text-slate-400">
                {placement === 2 ? t.nearMiss(1) : placement <= 10 ? t.nearMiss(placement - 1) : t.top10Miss(placement - 10)}
              </div>
            )}
            <div className="mt-4 grid grid-cols-3 gap-2 text-center">
              <Stat label={t.stats.kills} value={String(s.kills)} />
              <Stat label={t.stats.accuracy} value={answers ? `${Math.round((correct / answers) * 100)}%` : '–'} />
              <Stat label={t.stats.headshots} value={String(s.headshots)} />
              <Stat label={t.stats.damage} value={String(s.damage)} />
              <Stat label={t.stats.answered} value={`${correct}/${answers}`} />
              <Stat label={t.stats.survived} value={fmtTime(seconds)} />
            </div>
          </div>
        </div>

        {/* Rank */}
        <div className="lms-panel rounded-2xl p-4">
          <div className="flex items-center justify-between gap-3">
            <RankBadge rp={rpShown} lang={lang} size={48} />
            <div className="text-right">
              <div className={cls('lms-display text-4xl', outcome.rp >= 0 ? 'text-emerald-300' : 'text-rose-300')}>
                {outcome.rp >= 0 ? '+' : ''}
                {outcome.rp} {t.rp}
              </div>
              {outcome.promoted && <div className="lms-pop text-sm font-bold uppercase text-amber-300">▲ {t.rankUp}</div>}
              {outcome.demoted && <div className="text-sm uppercase text-rose-300">▼ {t.rankDown}</div>}
            </div>
          </div>
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-800">
            <div className="h-full rounded-full transition-[width] duration-300" style={{ width: `${rankOf(rpShown).progress * 100}%`, background: rankOf(rpShown).tier.color }} />
          </div>
          <ul className="mt-3 grid gap-1 text-sm">
            {rows.map(([label, v]) => (
              <li key={label} className="flex justify-between text-slate-300">
                <span>{label}</span>
                <span className={v < 0 ? 'text-rose-300' : 'text-slate-100'}>
                  {v >= 0 ? '+' : ''}
                  {v}
                </span>
              </li>
            ))}
          </ul>
          <div className="mt-2 text-xs text-sky-300">{t.xpEarned(outcome.xp)}</div>
        </div>

        {/* Death recap */}
        {!won && (
          <div className="rounded-2xl border border-rose-500/40 bg-rose-950/30 p-4">
            <div className="lms-display text-3xl uppercase text-rose-300">{killerBot ? t.killedBy(killerBot.name) : killer?.noise ? t.killedByNoise : t.leftMatch}</div>
            {killerWeapon && (
              <div className="text-sm text-slate-300">
                {t.withModel(`${killerWeapon.icon} ${killerWeapon.short}`)} <span className="text-slate-500">— {killerWeapon.tagline}</span>
              </div>
            )}
            {deathQ && (
              <div className="mt-3 rounded-xl bg-slate-950/60 p-3">
                <div className="text-[11px] font-bold uppercase tracking-wider text-rose-300">{t.theQuestion}</div>
                <p className="mt-1 text-[15px] font-medium text-slate-50">{deathQ.q}</p>
                {deathLog && (
                  <p className="mt-2 text-sm text-rose-200">
                    {deathLog.picked === null ? t.timedOut : `${t.yourAnswer}: ${deathQ.o[deathLog.picked]}`}
                  </p>
                )}
                <p className="mt-1 text-sm text-emerald-200">
                  ✓ {t.rightAnswer}: {deathQ.o[deathQ.c]}
                </p>
                {deathQ.e && <p className="mt-2 text-sm leading-relaxed text-slate-300">{deathQ.e}</p>}
                <a href={lessonHref(deathQ.s, deathQ.ls)} className="mt-3 inline-flex rounded-lg bg-slate-100 px-3 py-1.5 text-sm font-semibold text-slate-900 hover:bg-white">
                  📖 {t.study} →
                </a>
              </div>
            )}
            {killerBot && <p className="mt-3 text-sm text-amber-200">☠ {t.revengeNext}</p>}
          </div>
        )}

        {/* New models */}
        {outcome.newModels.length > 0 && (
          <div className="lms-panel rounded-2xl p-4">
            <div className="lms-display text-2xl uppercase text-emerald-300">{t.newModels}</div>
            <ul className="mt-2 grid gap-2">
              {outcome.newModels.map((slug) => {
                const m = topics[slug];
                if (!m) return null;
                return (
                  <li key={slug} className="flex items-start gap-2 text-sm">
                    <span className="text-xl" aria-hidden>
                      {m.icon}
                    </span>
                    <span>
                      <a href={m.href} className="font-semibold text-slate-100 underline decoration-slate-600 underline-offset-2 hover:decoration-slate-300">
                        {m.short}
                      </a>
                      <span className="block text-slate-400">{m.tagline}</span>
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        {/* Lessons from the fight */}
        <div className="lms-panel rounded-2xl p-4">
          <div className="lms-display text-2xl uppercase text-slate-100">{t.fightLessons}</div>
          {missed.length === 0 ? (
            <p className="mt-1 text-sm text-slate-400">{t.fightLessonsNone}</p>
          ) : (
            <>
              <p className="mt-1 text-xs text-slate-400">{t.sentToTraining}</p>
              <ul className="mt-2 grid gap-2">
                {missed.map(({ l, q }) => (
                  <li key={l.qi}>
                    <details className="rounded-xl bg-slate-950/50 p-3 [&_summary::-webkit-details-marker]:hidden">
                      <summary className="cursor-pointer list-none text-sm text-slate-100">
                        <span className="mr-1 text-rose-300">✕</span>
                        {q.q}
                      </summary>
                      <p className="mt-2 text-sm text-emerald-200">✓ {q.o[q.c]}</p>
                      {q.e && <p className="mt-1 text-sm leading-relaxed text-slate-300">{q.e}</p>}
                      <a href={lessonHref(q.s, q.ls)} className="mt-2 inline-block text-xs font-semibold text-sky-300 hover:text-sky-200">
                        {topics[q.s]?.icon} {t.study} →
                      </a>
                    </details>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </div>

      {/* Sticky actions */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-700/40 bg-slate-950/90 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur">
        <div className="mx-auto flex max-w-2xl gap-2">
          <button type="button" onClick={onLobby} className="lms-display rounded-2xl border border-slate-600 px-5 text-2xl uppercase text-slate-200 hover:bg-slate-800">
            {t.lobby}
          </button>
          <button type="button" onClick={onAgain} className="lms-cta lms-display flex-1 rounded-2xl py-3 text-3xl uppercase" autoFocus>
            {t.playAgain}
          </button>
        </div>
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-slate-900/70 px-2 py-2">
      <div className="lms-display text-3xl leading-none text-slate-50">{value}</div>
      <div className="mt-1 text-[10px] uppercase tracking-wider text-slate-400">{label}</div>
    </div>
  );
}

export default Results;
