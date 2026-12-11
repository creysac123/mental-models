import { useEffect, useMemo, useState } from 'react';
import { cx } from '@/components/react/cx';
import { dispatch, getState, subscribe } from '@/lib/game/store';
import { dayKey, dueCards, nextHeartIn, statValue } from '@/lib/game/engine';
import {
  ACHIEVEMENTS,
  FREEZE_COST,
  HEARTS_COST,
  MAX_FREEZES,
  MAX_HEARTS,
  TIER_NAMES,
  levelProgress,
  masteryRank,
  rankTitle,
} from '@/lib/game/rules';
import { gs, type GameStrings } from '@/lib/game/strings';
import { isLessonFinished, onProgressChange } from '@/lib/progress';
import type { GameState } from '@/lib/game/types';
import { Chest } from '@/components/react/game/Chest';
import { ReviewArena } from '@/components/react/game/ReviewArena';

export interface HubCourse {
  slug: string;
  title: string;
  icon?: string;
  href: string;
  lessons: { slug: string; title: string; href: string }[];
}

export interface PlayHubProps {
  lang: string;
  courses: HubCourse[];
  catalogHref: string;
}

const DAY = 86_400_000;

function questText(t: GameStrings, id: string, target: number) {
  const fn = (t.quest as Record<string, (n: number) => string>)[id];
  return fn ? fn(target) : id;
}

function weekXp(s: GameState, offsetWeeks: number, now: number): number {
  // Monday-based weeks, local time.
  const d = new Date(now);
  const dow = (d.getDay() + 6) % 7;
  const start = new Date(d.getFullYear(), d.getMonth(), d.getDate() - dow - 7 * offsetWeeks).getTime();
  let sum = 0;
  for (let i = 0; i < 7; i++) {
    const k = dayKey(start + i * DAY + DAY / 2);
    // Only count up to "now" for the current week, and the same elapsed span last week.
    if (offsetWeeks === 0 && start + i * DAY > now) break;
    if (offsetWeeks === 1 && i > dow) break;
    sum += s.days[k]?.xp ?? 0;
  }
  return sum;
}

/**
 * The progress hub: continue button, daily quests, review/blitz, chests,
 * streak shop, activity heatmap, achievements, course mastery and journal.
 */
export function PlayHub({ lang, courses, catalogHref }: PlayHubProps) {
  const t = gs(lang);
  const L = lang === 'es' ? 'es' : 'en';
  const [s, setS] = useState<GameState | null>(null);
  const [now, setNow] = useState(Date.now());
  const [arena, setArena] = useState<'review' | 'blitz' | null>(null);
  const [progressTick, setProgressTick] = useState(0);
  // Keep an opened chest on screen for a moment so its prize can be seen.
  const [chestHold, setChestHold] = useState(false);
  const [chestRound, setChestRound] = useState(0);

  useEffect(() => {
    setS(getState());
    const unsub = subscribe((next) => setS(next));
    const off = onProgressChange(() => setProgressTick((n) => n + 1));
    const id = window.setInterval(() => setNow(Date.now()), 15_000);
    if (location.hash === '#review') setArena('review');
    return () => {
      unsub();
      off();
      window.clearInterval(id);
    };
  }, []);

  const courseProgress = useMemo(() => {
    if (!s) return [];
    return courses.map((c) => {
      const done = c.lessons.filter((l) => isLessonFinished(c.slug, l.slug)).length;
      return { c, done, total: c.lessons.length };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [courses, s, progressTick]);

  const upNext = useMemo(() => {
    const started = courseProgress.filter((p) => p.done > 0 && p.done < p.total);
    // Most recently touched started course first.
    started.sort((a, b) => (s?.topics[b.c.slug]?.lastAt ?? 0) - (s?.topics[a.c.slug]?.lastAt ?? 0));
    const pick = started[0] ?? courseProgress.find((p) => p.done < p.total);
    if (!pick) return null;
    const lesson = pick.c.lessons.find((l) => !isLessonFinished(pick.c.slug, l.slug)) ?? pick.c.lessons[0];
    return { course: pick.c, lesson, done: pick.done, total: pick.total };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [courseProgress, progressTick]);

  if (!s) {
    return <div className="h-96 animate-pulse rounded-3xl bg-surface-sunken" aria-hidden />;
  }

  const lp = levelProgress(s.xp);
  const today = s.days[dayKey(now)];
  const goal = s.settings.dailyGoal;
  const todayXp = today?.xp ?? 0;
  const due = dueCards(s, now).length;
  const deckSize = Object.keys(s.deck).length;
  const accuracy = s.stats.answers ? Math.round((s.stats.correct / s.stats.answers) * 100) : 0;
  const thisWeek = weekXp(s, 0, now);
  const lastWeek = weekXp(s, 1, now);
  const boostLeft = Math.max(0, s.boostUntil - now);
  const started = courseProgress.filter((p) => p.done > 0);

  return (
    <div className="flex flex-col gap-6">
      {/* Hero: level + continue */}
      <section className="grid gap-4 lg:grid-cols-[1.2fr_1fr]">
        <div className="brutal-lg relative overflow-hidden bg-gradient-to-br from-brand-500 to-accent-500 p-6 text-white sm:p-8">
          <p className="font-display text-sm font-semibold uppercase tracking-widest opacity-90">{rankTitle(lp.level, L)}</p>
          <div className="mt-2 flex items-end gap-4">
            <span className="font-display text-6xl font-black leading-none">{lp.level}</span>
            <span className="pb-1 text-sm opacity-90">
              {t.level} · {s.xp.toLocaleString(lang)} XP
            </span>
          </div>
          <div className="mt-4 h-3 overflow-hidden rounded-full bg-white/30">
            <div className="h-full rounded-full bg-white transition-all duration-700" style={{ width: `${lp.pct}%` }} />
          </div>
          <p className="mt-1 text-xs opacity-90">
            {lp.into} / {lp.span} XP → {t.level} {lp.level + 1}
          </p>
          <div className="mt-5 flex flex-wrap gap-2 text-sm font-semibold">
            <span className="rounded-pill bg-white/20 px-3 py-1">🔥 {t.streakDays(s.streak.current)}</span>
            <span className="rounded-pill bg-white/20 px-3 py-1">
              ❤️ {s.hearts}/{MAX_HEARTS}
              {s.hearts < MAX_HEARTS && <span className="ml-1 opacity-80">· {Math.ceil(nextHeartIn(s, now) / 60000)}m</span>}
            </span>
            <span className="rounded-pill bg-white/20 px-3 py-1">💎 {s.gems}</span>
            {boostLeft > 0 && <span className="rounded-pill bg-white px-3 py-1 text-brand-700">🚀 {t.boostActive} · {Math.ceil(boostLeft / 60000)}m</span>}
          </div>
        </div>

        <div className="brutal-lg flex flex-col justify-between gap-4 bg-surface p-6 sm:p-8">
          <div>
            <p className="font-display text-xs font-bold uppercase tracking-widest text-brand-600">{t.upNext}</p>
            {upNext ? (
              <>
                <p className="mt-2 text-sm text-ink-500">
                  {upNext.course.icon && <span aria-hidden>{upNext.course.icon} </span>}
                  {upNext.course.title} · {upNext.done}/{upNext.total}
                </p>
                <p className="mt-1 font-display text-xl font-bold text-ink-900">{upNext.lesson.title}</p>
              </>
            ) : (
              <p className="mt-2 text-ink-600">🏆</p>
            )}
          </div>
          <div className="flex flex-col gap-2">
            {upNext && (
              <a href={upNext.lesson.href} className="brutal-btn game-glow bg-brand-600 px-6 py-4 text-center font-display text-lg text-white hover:bg-brand-700">
                ▶ {s.stats.lessons > 0 ? t.continueLearning : t.startLearning}
              </a>
            )}
            <div>
              <div className="flex justify-between text-xs font-semibold text-ink-500">
                <span>🎯 {t.todayGoal}</span>
                <span className="tabular-nums">
                  {Math.min(todayXp, goal)}/{goal} XP
                </span>
              </div>
              <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-ink-100">
                <div
                  className={cx('h-full rounded-full transition-all duration-700', todayXp >= goal ? 'bg-[color:var(--color-success)]' : 'bg-brand-500')}
                  style={{ width: `${Math.min(100, (todayXp / goal) * 100)}%` }}
                />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Quests + chests */}
      <section className="grid gap-4 lg:grid-cols-[1.2fr_1fr]">
        <div className="brutal-lg bg-surface p-6">
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="font-display text-lg font-bold text-ink-900">📜 {t.dailyQuests}</h2>
            <span className="text-xs text-ink-500">{t.questsReset}</span>
          </div>
          <ul className="mt-4 flex flex-col gap-3">
            {s.quests.items.map((q) => (
              <li key={q.id} className={cx('rounded-2xl p-3', q.claimed ? 'bg-emerald-50' : 'bg-surface-sunken')}>
                <div className="flex items-center justify-between gap-3 text-sm">
                  <span className={cx('font-semibold', q.claimed ? 'text-emerald-800' : 'text-ink-800')}>
                    {q.claimed ? '✅' : '◻️'} {questText(t, q.id, q.target)}
                  </span>
                  <span className="shrink-0 tabular-nums text-ink-500">
                    {q.progress}/{q.target}
                  </span>
                </div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-white">
                  <div className={cx('h-full rounded-full transition-all duration-500', q.claimed ? 'bg-emerald-500' : 'bg-brand-500')} style={{ width: `${(q.progress / q.target) * 100}%` }} />
                </div>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-ink-500">🎁 {s.quests.bonusClaimed ? `✓ ${t.allQuests}` : t.questsBonus}</p>
        </div>

        <div className="brutal-lg flex flex-col items-center justify-center gap-3 bg-brand-50 p-6 text-center">
          {s.chests > 0 || chestHold ? (
            <>
              {s.chests > 0 && <p className="font-display font-bold text-ink-900">{t.chestsWaiting(s.chests)}</p>}
              <Chest
                key={chestRound}
                lang={lang}
                onOpened={() => {
                  setChestHold(true);
                  window.setTimeout(() => {
                    setChestHold(false);
                    setChestRound((n) => n + 1);
                  }, 3500);
                }}
              />
            </>
          ) : (
            <>
              <p className="text-5xl opacity-50" aria-hidden>
                🎁
              </p>
              <p className="text-sm text-ink-600">{t.earnRules[2]}</p>
            </>
          )}
        </div>
      </section>

      {/* Review + Blitz */}
      <section id="review" className="grid gap-4 sm:grid-cols-2">
        <div className="brutal-lg flex flex-col gap-3 bg-surface p-6">
          <h2 className="font-display text-lg font-bold text-ink-900">🧠 {t.reviewTitle}</h2>
          <p className="text-sm text-ink-600">{t.reviewBody}</p>
          <p className="text-sm font-semibold text-brand-700">
            {due > 0 ? t.reviewDue(due) : t.reviewNone} {deckSize > 0 && <span className="font-normal text-ink-500">· {t.deckSize(deckSize)}</span>}
          </p>
          <button
            type="button"
            disabled={due === 0}
            onClick={() => setArena('review')}
            className={cx('brutal-btn mt-auto px-5 py-3 font-display text-white', due > 0 ? 'game-glow bg-brand-600 hover:bg-brand-700' : 'bg-ink-300')}
          >
            {t.startReview}
          </button>
        </div>
        <div className="brutal-lg flex flex-col gap-3 bg-surface p-6">
          <h2 className="font-display text-lg font-bold text-ink-900">⏱️ {t.blitzTitle}</h2>
          <p className="text-sm text-ink-600">{t.blitzBody}</p>
          <p className="text-sm font-semibold text-brand-700">{t.blitzBest(s.stats.blitzBest)}</p>
          <button
            type="button"
            disabled={deckSize < 4}
            onClick={() => setArena('blitz')}
            className={cx('brutal-btn mt-auto px-5 py-3 font-display text-white', deckSize >= 4 ? 'bg-ink-800 hover:bg-ink-900' : 'bg-ink-300')}
          >
            {deckSize >= 4 ? t.startBlitz : t.blitzNeed}
          </button>
        </div>
      </section>

      {/* Week race + heatmap */}
      <section className="grid gap-4 lg:grid-cols-[1fr_1.4fr]">
        <div className="brutal-lg bg-surface p-6">
          <h2 className="font-display text-lg font-bold text-ink-900">👻 {t.vsYou}</h2>
          <div className="mt-4 flex flex-col gap-3">
            {[
              { label: t.thisWeek, v: thisWeek, cls: 'bg-brand-500' },
              { label: t.lastWeek, v: lastWeek, cls: 'bg-ink-300' },
            ].map((row) => (
              <div key={row.label}>
                <div className="flex justify-between text-sm">
                  <span className="text-ink-600">{row.label}</span>
                  <span className="font-semibold tabular-nums text-ink-900">{row.v} XP</span>
                </div>
                <div className="mt-1 h-3 overflow-hidden rounded-full bg-ink-100">
                  <div className={cx('h-full rounded-full transition-all duration-700', row.cls)} style={{ width: `${Math.min(100, (row.v / Math.max(1, thisWeek, lastWeek)) * 100)}%` }} />
                </div>
              </div>
            ))}
            <p className="text-sm font-semibold text-brand-700">
              {thisWeek >= lastWeek ? `🏁 ${t.ahead(thisWeek - lastWeek)}` : `🏃 ${t.behind(lastWeek - thisWeek + 1)}`}
            </p>
          </div>
        </div>
        <Heatmap s={s} now={now} t={t} />
      </section>

      {/* Achievements */}
      <section className="brutal-lg bg-surface p-6">
        <h2 className="font-display text-lg font-bold text-ink-900">🏅 {t.achievements}</h2>
        <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {ACHIEVEMENTS.map((a) => {
            const tier = s.achievements[a.id]?.tier ?? 0;
            const value = statValue(s, a.stat);
            const nextTarget = a.tiers[tier];
            const hidden = a.secret && tier === 0;
            const [name, desc] = t.ach[a.id] ?? [a.id, ''];
            return (
              <li key={a.id} className={cx('rounded-2xl p-3', tier > 0 ? 'bg-amber-50 ring-1 ring-amber-200' : 'bg-surface-sunken')}>
                <div className="flex items-center gap-2">
                  <span className={cx('text-2xl', tier === 0 && 'opacity-40 grayscale')} aria-hidden>
                    {hidden ? '❓' : a.icon}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-ink-900">{hidden ? t.secret : name}</p>
                    <p className="text-xs text-ink-500">{tier > 0 ? TIER_NAMES[L][tier - 1] : t.locked}</p>
                  </div>
                </div>
                {!hidden && (
                  <>
                    <p className="mt-2 text-xs text-ink-500">{desc}</p>
                    {nextTarget !== undefined && (
                      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white">
                        <div className="h-full rounded-full bg-amber-400" style={{ width: `${Math.min(100, (value / nextTarget) * 100)}%` }} />
                      </div>
                    )}
                    <p className="mt-1 text-[11px] tabular-nums text-ink-400">
                      {Math.min(value, nextTarget ?? value)}/{nextTarget ?? a.tiers[a.tiers.length - 1]}
                    </p>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      {/* Course mastery (SkillTree-style ranks) */}
      {started.length > 0 && (
        <section className="brutal-lg bg-surface p-6">
          <h2 className="font-display text-lg font-bold text-ink-900">🕸️ {L === 'es' ? 'Dominio por curso' : 'Course mastery'}</h2>
          <ul className="mt-4 grid gap-2 sm:grid-cols-2">
            {started.map(({ c, done, total }) => {
              const rank = masteryRank(done, total);
              return (
                <li key={c.slug}>
                  <a href={c.href} className="flex items-center justify-between gap-3 rounded-2xl bg-surface-sunken px-4 py-3 hover:bg-brand-50">
                    <span className="min-w-0 truncate text-sm font-semibold text-ink-800">
                      {c.icon && <span aria-hidden>{c.icon} </span>}
                      {c.title}
                    </span>
                    <span className="flex shrink-0 items-center gap-1" aria-label={`${rank}/5`}>
                      {[1, 2, 3, 4, 5].map((n) => (
                        <span key={n} className={cx('h-2.5 w-2.5 rounded-full', n <= rank ? 'bg-brand-500' : 'bg-ink-200')} />
                      ))}
                      <span className="ml-2 text-xs tabular-nums text-ink-500">
                        {done}/{total}
                      </span>
                    </span>
                  </a>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {/* Stats + recent runs */}
      <section className="grid gap-4 lg:grid-cols-2">
        <div className="brutal-lg bg-surface p-6">
          <h2 className="font-display text-lg font-bold text-ink-900">📊 {t.stats}</h2>
          <dl className="mt-4 grid grid-cols-3 gap-2">
            {[
              [t.statLabels.xp, s.xp.toLocaleString(lang)],
              [t.statLabels.lessons, s.stats.lessons],
              [t.statLabels.courses, s.stats.courses],
              [t.statLabels.accuracy, `${accuracy}%`],
              [t.statLabels.bestStreak, s.streak.best],
              [t.statLabels.bestCombo, s.bestCombo],
            ].map(([k, v]) => (
              <div key={String(k)} className="rounded-2xl bg-surface-sunken p-3 text-center">
                <dt className="text-[11px] text-ink-500">{k}</dt>
                <dd className="font-display text-lg font-bold tabular-nums text-ink-900">{v}</dd>
              </div>
            ))}
          </dl>
        </div>
        <div className="brutal-lg bg-surface p-6">
          <h2 className="font-display text-lg font-bold text-ink-900">🕹️ {t.recent}</h2>
          {s.results.length === 0 ? (
            <p className="mt-4 text-sm text-ink-500">—</p>
          ) : (
            <ul className="mt-3 flex flex-col divide-y divide-edge">
              {s.results.slice(0, 5).map((r) => (
                <li key={r.key + r.at} className="flex items-center justify-between gap-3 py-2 text-sm">
                  <a href={r.href} className="min-w-0 truncate text-ink-800 hover:text-brand-700">
                    {r.title}
                  </a>
                  <span className="shrink-0 tabular-nums text-ink-500">
                    +{r.xp} XP · {r.accuracy}%
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {/* Journal */}
      <section className="brutal-lg bg-surface p-6">
        <h2 className="font-display text-lg font-bold text-ink-900">✍️ {t.journal}</h2>
        {s.journal.length === 0 ? (
          <p className="mt-3 text-sm text-ink-500">{t.journalEmpty}</p>
        ) : (
          <ul className="mt-3 flex flex-col gap-2">
            {s.journal.slice(0, 8).map((j) => (
              <li key={j.at} className="rounded-2xl bg-surface-sunken p-3">
                <p className="text-sm text-ink-800">“{j.text}”</p>
                <p className="mt-1 text-xs text-ink-500">
                  {j.title} · {new Date(j.at).toLocaleDateString(lang)}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Shop + settings + rules */}
      <section className="grid gap-4 lg:grid-cols-3">
        <div className="brutal-lg flex flex-col gap-3 bg-surface p-6">
          <h2 className="font-display text-lg font-bold text-ink-900">🧊 {t.freezes}</h2>
          <p className="text-3xl" aria-label={`${s.streak.freezes}/${MAX_FREEZES}`}>
            {Array.from({ length: MAX_FREEZES }, (_, i) => (
              <span key={i} className={i < s.streak.freezes ? '' : 'opacity-25 grayscale'}>
                🧊
              </span>
            ))}
          </p>
          <button
            type="button"
            disabled={s.gems < FREEZE_COST || s.streak.freezes >= MAX_FREEZES}
            onClick={() => dispatch({ type: 'buyFreeze' })}
            className="brutal-btn bg-sky-50 px-4 py-2.5 text-sm text-sky-900 hover:bg-sky-100 disabled:opacity-40"
          >
            {s.streak.freezes >= MAX_FREEZES ? t.maxFreezes : t.buyFreeze(FREEZE_COST)}
          </button>
          {s.hearts < MAX_HEARTS && (
            <button
              type="button"
              disabled={s.gems < HEARTS_COST}
              onClick={() => dispatch({ type: 'buyHearts' })}
              className="brutal-btn bg-rose-50 px-4 py-2.5 text-sm text-rose-900 hover:bg-rose-100 disabled:opacity-40"
            >
              ❤️ {t.refillWithGems(HEARTS_COST)}
            </button>
          )}
        </div>
        <div className="brutal-lg flex flex-col gap-3 bg-surface p-6">
          <h2 className="font-display text-lg font-bold text-ink-900">⚙️ {t.settings}</h2>
          <label className="flex items-center justify-between gap-3 text-sm text-ink-800">
            {t.sound}
            <input type="checkbox" className="h-5 w-5 accent-brand-600" checked={s.settings.sound} onChange={(e) => dispatch({ type: 'settings', patch: { sound: e.target.checked } })} />
          </label>
          <label className="flex items-center justify-between gap-3 text-sm text-ink-800">
            {t.cardModeDefault}
            <input type="checkbox" className="h-5 w-5 accent-brand-600" checked={s.settings.cardMode} onChange={(e) => dispatch({ type: 'settings', patch: { cardMode: e.target.checked } })} />
          </label>
          <fieldset>
            <legend className="text-sm text-ink-800">{t.goalOptions}</legend>
            <div className="mt-2 grid grid-cols-2 gap-2">
              {[30, 50, 100, 200].map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => dispatch({ type: 'settings', patch: { dailyGoal: g } })}
                  aria-pressed={goal === g}
                  className={cx('rounded-xl px-3 py-2 text-xs font-semibold', goal === g ? 'bg-brand-600 text-white' : 'bg-surface-sunken text-ink-700 hover:bg-brand-50')}
                >
                  {t.goalNames[g]} · {g} XP
                </button>
              ))}
            </div>
          </fieldset>
        </div>
        <div className="brutal-lg bg-surface p-6">
          <h2 className="font-display text-lg font-bold text-ink-900">💡 {t.howItWorks}</h2>
          <ul className="mt-3 flex list-disc flex-col gap-1.5 pl-5 text-sm text-ink-600">
            {t.earnRules.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
          <a href={catalogHref} className="mt-4 inline-block text-sm font-semibold text-brand-700 hover:underline">
            {lang === 'es' ? 'Ver el mapa de cursos →' : 'See the course map →'}
          </a>
        </div>
      </section>

      {arena && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[165] flex items-end justify-center bg-ink-900/50 backdrop-blur-sm sm:items-center sm:p-6"
          onClick={(e) => {
            if (e.target === e.currentTarget) setArena(null);
          }}
        >
          <div className="game-pop max-h-[92dvh] w-full max-w-xl overflow-y-auto rounded-t-3xl bg-surface p-6 shadow-2xl sm:rounded-3xl sm:p-8">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-display text-xl font-bold text-ink-900">{arena === 'review' ? `🧠 ${t.reviewTitle}` : `⏱️ ${t.blitzTitle}`}</h2>
              <button type="button" onClick={() => setArena(null)} aria-label={t.close} className="rounded-pill px-2 py-1 text-ink-500 hover:bg-ink-100">
                ✕
              </button>
            </div>
            <ReviewArena lang={lang} mode={arena} onClose={() => setArena(null)} />
          </div>
        </div>
      )}
    </div>
  );
}

function Heatmap({ s, now, t }: { s: GameState; now: number; t: GameStrings }) {
  const weeks = 16;
  const d = new Date(now);
  const dow = (d.getDay() + 6) % 7;
  const end = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const start = end - (weeks * 7 - 7 + dow) * DAY;
  const cols: { k: string; xp: number; future: boolean }[][] = [];
  for (let w = 0; w < weeks; w++) {
    const col = [];
    for (let i = 0; i < 7; i++) {
      const ms = start + (w * 7 + i) * DAY + DAY / 2;
      const k = dayKey(ms);
      col.push({ k, xp: s.days[k]?.xp ?? 0, future: ms > end + DAY });
    }
    cols.push(col);
  }
  const shade = (xp: number) =>
    xp === 0 ? 'bg-ink-100' : xp < 20 ? 'bg-brand-200' : xp < 60 ? 'bg-brand-300' : xp < 150 ? 'bg-brand-500' : 'bg-brand-700';
  return (
    <div className="brutal-lg bg-surface p-6">
      <div className="flex items-baseline justify-between">
        <h2 className="font-display text-lg font-bold text-ink-900">📅 {t.activity}</h2>
        <span className="text-xs text-ink-500">{t.last16}</span>
      </div>
      <div className="mt-4 flex gap-1 overflow-x-auto pb-1">
        {cols.map((col, ci) => (
          <div key={ci} className="flex flex-col gap-1">
            {col.map((c) => (
              <span key={c.k} title={`${c.k}: ${c.xp} XP`} className={cx('h-3.5 w-3.5 rounded-[3px]', c.future ? 'bg-transparent' : shade(c.xp))} />
            ))}
          </div>
        ))}
      </div>
      <div className="mt-2 flex items-center justify-end gap-1 text-[11px] text-ink-500">
        {t.less}
        {['bg-ink-100', 'bg-brand-200', 'bg-brand-300', 'bg-brand-500', 'bg-brand-700'].map((c) => (
          <span key={c} className={cx('h-3 w-3 rounded-[3px]', c)} />
        ))}
        {t.more}
      </div>
    </div>
  );
}

export default PlayHub;
