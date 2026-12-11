/**
 * Lobby side panels: Arsenal (models as weapons, upgraded by studying),
 * Mind Pass (season track), Career (stats, history, locker) and Training.
 */
import { useMemo, useState } from 'react';
import { FRAMES, PASS_REWARDS, PASS_TIER_XP, PASS_TIERS, REGIONS, WEAPON_CLASS } from '@/lib/royale/config';
import { weaponPower, type Mastery } from '@/lib/royale/match';
import { passTier, rankOf, seasonInfo, seasonXp } from '@/lib/royale/profile';
import { rs } from '@/lib/royale/strings';
import { dueCards } from '@/lib/game/engine';
import { gs } from '@/lib/game/strings';
import { ReviewArena } from '@/components/react/game/ReviewArena';
import { PlayHub, type HubCourse } from '@/components/react/game/PlayHub';
import { Avatar, Bar, RankBadge, WeaponCard, cls, fmtTime } from '@/components/react/royale/ui';
import type { GameState } from '@/lib/game/types';
import type { PassReward } from '@/lib/royale/config';
import type { Profile, RegionId, TopicMeta } from '@/lib/royale/types';

/* ───────────────────────── Arsenal ───────────────────────── */

export function Arsenal({
  lang,
  topics,
  regionTopics,
  profile,
  game,
  mastery,
}: {
  lang: string;
  topics: Record<string, TopicMeta>;
  regionTopics: Record<RegionId, string[]>;
  profile: Profile;
  game: GameState;
  mastery: (slug: string) => Mastery;
}) {
  const t = rs(lang);
  const [open, setOpen] = useState<string | null>(null);
  const all = Object.keys(topics);
  const unlocked = (slug: string) => !!profile.discovered[slug] || mastery(slug).lessons > 0;
  const count = all.filter(unlocked).length;
  const sel = open ? topics[open] : null;
  return (
    <div className="flex flex-col gap-4">
      <div>
        <div className="lms-display text-4xl uppercase text-slate-50">{t.arsenalTitle}</div>
        <p className="text-sm text-slate-400">{t.arsenalBody}</p>
        <div className="mt-2 flex items-center gap-3">
          <Bar value={count} max={all.length} color="#34d399" className="flex-1" />
          <span className="text-xs text-slate-300">{t.discovered(count, all.length)}</span>
        </div>
      </div>
      {REGIONS.map((r) => (
        <section key={r.id}>
          <h3 className="lms-display mb-2 flex items-center gap-2 text-2xl uppercase" style={{ color: r.color }}>
            <span aria-hidden>{r.icon}</span> {lang === 'es' ? r.name.es : r.name.en}
          </h3>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {(regionTopics[r.id] ?? []).map((slug) => {
              const m = topics[slug];
              const ms = mastery(slug);
              const on = unlocked(slug);
              const p = weaponPower({ topics, mastery }, { topic: slug, rarity: 'common' });
              const a = profile.arsenal[slug];
              return (
                <button
                  key={slug}
                  type="button"
                  onClick={() => setOpen(slug)}
                  className={cls(
                    'lms-panel relative flex flex-col gap-1 rounded-xl p-2.5 text-left transition hover:bg-slate-800/80',
                    !on && 'opacity-55',
                    p.gold && 'ring-1 ring-amber-300/70',
                  )}
                >
                  <div className="flex items-center gap-2">
                    <span className={cls('text-2xl', !on && 'grayscale')} aria-hidden>
                      {m.icon}
                    </span>
                    <span className={cls('lms-display truncate text-xl uppercase leading-none', p.gold ? 'text-amber-300' : 'text-slate-100')}>{m.short}</span>
                  </div>
                  <div className="text-[10px] uppercase tracking-wide text-slate-400">
                    {lang === 'es' ? WEAPON_CLASS[m.level].name.es : WEAPON_CLASS[m.level].name.en} · {t.dmg} {p.dmg} {p.scope && '🔭'}
                    {p.mag && '🧲'}
                    {p.gold && '✨'}
                  </div>
                  <Bar value={ms.lessons} max={Math.max(1, ms.total)} color={p.gold ? '#fbbf24' : '#38bdf8'} height={4} />
                  <div className="flex justify-between text-[10px] text-slate-500">
                    <span>{on ? t.lessonsDone(ms.lessons, ms.total) : `🔒 ${t.locked}`}</span>
                    {a?.kills ? <span>☠ {a.kills}</span> : null}
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      ))}

      {sel && (
        <Sheet onClose={() => setOpen(null)}>
          <ModelDetail lang={lang} meta={sel} topics={topics} mastery={mastery} profile={profile} game={game} />
        </Sheet>
      )}
    </div>
  );
}

function ModelDetail({
  lang,
  meta,
  topics,
  mastery,
  profile,
  game,
}: {
  lang: string;
  meta: TopicMeta;
  topics: Record<string, TopicMeta>;
  mastery: (slug: string) => Mastery;
  profile: Profile;
  game: GameState;
}) {
  const t = rs(lang);
  const ms = mastery(meta.slug);
  const p = weaponPower({ topics, mastery }, { topic: meta.slug, rarity: 'common' });
  const a = profile.arsenal[meta.slug];
  const done = (lesson: string) => !!game.lessonsPaid[`${meta.slug}/${lesson}`];
  const next = meta.lessons.find((l) => !done(l.slug));
  const rows: [string, boolean, string][] = [
    [`🔭 ${t.attachments.scope}`, p.scope, t.attachmentHelp.scope],
    [`🧲 ${t.attachments.mag}`, p.mag, t.attachmentHelp.mag],
    [`✨ ${t.attachments.gold}`, p.gold, t.attachmentHelp.gold],
  ];
  return (
    <div className="flex flex-col gap-3">
      <WeaponCard meta={meta} weapon={{ topic: meta.slug, rarity: 'common' }} power={p} lang={lang} />
      <p className="text-sm leading-relaxed text-slate-300">{meta.description}</p>
      <div className="grid gap-1.5">
        {rows.map(([label, ok, help]) => (
          <div key={label} className={cls('flex items-start gap-2 rounded-lg px-2.5 py-1.5 text-sm', ok ? 'bg-emerald-500/10 text-emerald-200' : 'bg-slate-800/60 text-slate-300')}>
            <span className="w-5 shrink-0">{ok ? '✓' : '○'}</span>
            <span>
              <b>{label}</b>
              <span className="block text-xs text-slate-400">{help}</span>
            </span>
          </div>
        ))}
        <div className="px-2.5 text-xs text-slate-500">{t.perLesson}</div>
      </div>
      {a && a.shots > 0 && (
        <div className="text-xs text-slate-400">
          ☠ {t.weaponKills(a.kills)} · 🎯 {Math.round((a.hits / Math.max(1, a.shots)) * 100)}%
        </div>
      )}
      <ol className="grid gap-1 text-sm">
        {meta.lessons.map((l) => (
          <li key={l.slug}>
            <a href={l.href} className="flex items-center gap-2 rounded-lg px-2 py-1 text-slate-300 hover:bg-slate-800">
              <span className={done(l.slug) ? 'text-emerald-300' : 'text-slate-600'}>{done(l.slug) ? '✓' : '○'}</span>
              <span className="truncate">{l.title}</span>
            </a>
          </li>
        ))}
      </ol>
      <div className="flex gap-2">
        {next ? (
          <a href={next.href} className="lms-cta lms-display flex-1 rounded-xl py-2 text-center text-2xl uppercase">
            📖 {t.studyNext}
          </a>
        ) : (
          <div className="flex-1 rounded-xl bg-amber-300/15 py-2 text-center font-semibold text-amber-200">✨ {t.mastered}</div>
        )}
        <a href={meta.href} className="rounded-xl border border-slate-600 px-4 py-2 text-sm text-slate-200 hover:bg-slate-800">
          {t.openCourse}
        </a>
      </div>
      {ms.total === 0 && null}
    </div>
  );
}

/* ───────────────────────── Mind Pass ───────────────────────── */

export function PassPanel({ lang, profile, game, onClaim }: { lang: string; profile: Profile; game: GameState; onClaim: (tier: number) => void }) {
  const t = rs(lang);
  const info = seasonInfo(Date.now(), lang);
  const xp = seasonXp(game.days, info.id);
  const pt = passTier(xp);
  return (
    <div className="flex flex-col gap-4">
      <div>
        <div className="text-[11px] font-bold uppercase tracking-[0.25em] text-sky-300">
          {t.season(info.number, info.name)} · {t.daysLeft(info.daysLeft)}
        </div>
        <div className="lms-display text-4xl uppercase text-slate-50">{t.passTitle}</div>
        <p className="text-sm text-slate-400">{t.passBody}</p>
      </div>
      <div className="lms-panel rounded-2xl p-4">
        <div className="flex items-baseline justify-between">
          <span className="lms-display text-3xl text-amber-300">{t.tierN(pt.tier)}</span>
          <span className="text-xs text-slate-400">{pt.max ? '★' : `${pt.into}/${PASS_TIER_XP} XP → ${t.tierN(pt.tier + 1)}`}</span>
        </div>
        <Bar value={pt.into} max={PASS_TIER_XP} color="#fbbf24" className="mt-2" height={10} />
      </div>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
        {PASS_REWARDS.map((rw, i) => {
          const tier = i + 1;
          const reached = tier <= pt.tier;
          const claimed = profile.pass.claimed.includes(tier);
          return (
            <div
              key={tier}
              className={cls(
                'relative flex flex-col items-center gap-1 rounded-xl border p-2 text-center',
                claimed ? 'border-emerald-500/40 bg-emerald-500/5' : reached ? 'border-amber-300/70 bg-amber-300/10' : 'border-slate-700/60 bg-slate-900/50 opacity-70',
              )}
            >
              <div className="text-[10px] uppercase tracking-wider text-slate-400">{t.tierN(tier)}</div>
              <div className="text-2xl" aria-hidden>
                {rewardIcon(rw)}
              </div>
              <div className="min-h-[2rem] text-[11px] leading-tight text-slate-200">{rewardLabel(rw, lang)}</div>
              {claimed ? (
                <span className="text-[11px] font-semibold text-emerald-300">✓ {t.claimed}</span>
              ) : reached ? (
                <button type="button" onClick={() => onClaim(tier)} className="lms-cta w-full rounded-md py-0.5 text-xs font-bold uppercase">
                  {t.claim}
                </button>
              ) : (
                <span className="text-[11px] text-slate-600">🔒</span>
              )}
            </div>
          );
        })}
      </div>
      <div className="text-center text-[11px] text-slate-500">
        {PASS_TIERS} × {PASS_TIER_XP} XP
      </div>
    </div>
  );
}

export function rewardIcon(rw: PassReward): string {
  return rw.kind === 'gems' ? '💎' : rw.kind === 'chest' ? '🎁' : rw.kind === 'title' ? '🏷️' : '🖼️';
}

export function rewardLabel(rw: PassReward, lang: string): string {
  const t = rs(lang);
  if (rw.kind === 'gems') return t.reward.gems(rw.n);
  if (rw.kind === 'chest') return t.reward.chest(rw.n);
  if (rw.kind === 'title') return `${t.reward.title}: ${t.titles[rw.id] ?? rw.id}`;
  return `${t.reward.frame}: ${t.frames[rw.id] ?? rw.id}`;
}

/** Claimable tiers right now (for the badge on the Pass tab). */
export function claimable(profile: Profile, game: GameState): number {
  const info = seasonInfo(Date.now(), 'en');
  const pt = passTier(seasonXp(game.days, info.id));
  let n = 0;
  for (let tier = 1; tier <= pt.tier; tier++) if (!profile.pass.claimed.includes(tier)) n += 1;
  return n;
}

/* ───────────────────────── Career ───────────────────────── */

export function Career({
  lang,
  profile,
  courses,
  catalogHref,
  onProfile,
}: {
  lang: string;
  profile: Profile;
  courses: HubCourse[];
  catalogHref: string;
  onProfile: (p: Profile) => void;
}) {
  const t = rs(lang);
  const st = profile.stats;
  const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '–');
  const deaths = Math.max(1, st.matches - st.wins);
  const cells: [string, string][] = [
    [t.career.matches, String(st.matches)],
    [t.career.wins, String(st.wins)],
    [t.career.winRate, pct(st.wins, st.matches)],
    [t.career.top10, pct(st.top10, st.matches)],
    [t.career.kills, String(st.kills)],
    [t.career.kd, st.matches ? (st.kills / deaths).toFixed(2) : '–'],
    [t.career.accuracy, pct(st.correct, st.answers)],
    [t.career.headshots, pct(st.headshots, Math.max(1, st.correct))],
    [t.career.best, st.bestPlacement ? `#${st.bestPlacement}` : '–'],
    [t.career.time, fmtTime(st.seconds)],
  ];
  const peak = rankOf(profile.peakRp);
  const [name, setName] = useState(profile.callsign);
  return (
    <div className="flex flex-col gap-4">
      <div className="lms-display text-4xl uppercase text-slate-50">{t.careerTitle}</div>
      <div className="lms-panel flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4">
        <RankBadge rp={profile.rp} lang={lang} size={52} />
        <div className="text-right text-xs text-slate-400">
          {t.career.peak}: <span style={{ color: peak.tier.color }}>{lang === 'es' ? peak.tier.name.es : peak.tier.name.en}</span> · {profile.peakRp} {t.rp}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        {cells.map(([k, v]) => (
          <div key={k} className="lms-panel rounded-xl p-2.5">
            <div className="lms-display text-3xl leading-none text-slate-50">{v}</div>
            <div className="mt-1 text-[10px] uppercase tracking-wider text-slate-400">{k}</div>
          </div>
        ))}
      </div>

      <section>
        <h3 className="lms-display mb-2 text-2xl uppercase text-slate-200">{t.history}</h3>
        {profile.history.length === 0 ? (
          <p className="text-sm text-slate-500">{t.noHistory}</p>
        ) : (
          <ul className="grid gap-1.5">
            {profile.history.slice(0, 12).map((h) => (
              <li key={h.at} className="lms-panel flex items-center gap-3 rounded-xl px-3 py-2 text-sm">
                <span className={cls('lms-display w-14 text-2xl', h.won ? 'text-amber-300' : h.placement <= 10 ? 'text-sky-300' : 'text-slate-300')}>
                  #{h.placement}
                </span>
                <span className="flex-1 text-slate-300">
                  {rs(lang).modes[h.mode].name} · ☠ {h.kills} · 🎯 {Math.round(h.accuracy * 100)}%
                </span>
                <span className={h.rp >= 0 ? 'text-emerald-300' : 'text-rose-300'}>
                  {h.rp >= 0 ? '+' : ''}
                  {h.rp}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="lms-panel rounded-2xl p-4">
        <h3 className="lms-display mb-3 text-2xl uppercase text-slate-200">{t.locker}</h3>
        <div className="flex items-center gap-3">
          <Avatar name={profile.callsign} frame={profile.cosmetics.frame} size={52} />
          <form
            className="flex flex-1 gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const clean = name.trim().replace(/\s+/g, '_').slice(0, 18);
              if (clean.length >= 3) onProfile({ ...profile, callsign: clean });
            }}
          >
            <label className="sr-only" htmlFor="lms-callsign">
              {t.callsign}
            </label>
            <input
              id="lms-callsign"
              value={name}
              maxLength={18}
              onChange={(e) => setName(e.target.value)}
              className="min-w-0 flex-1 rounded-lg border border-slate-600 bg-slate-900 px-3 py-2 text-slate-100"
            />
            <button type="submit" className="rounded-lg bg-slate-100 px-3 text-sm font-semibold text-slate-900">
              {t.save}
            </button>
          </form>
        </div>
        <div className="mt-3 text-[11px] uppercase tracking-wider text-slate-400">{t.title}</div>
        <div className="mt-1 flex flex-wrap gap-1.5">
          {['rookie', ...profile.cosmetics.owned.filter((x) => t.titles[x] && x !== 'rookie')].map((id) => (
            <button
              key={id}
              type="button"
              onClick={() => onProfile({ ...profile, cosmetics: { ...profile.cosmetics, title: id } })}
              className={cls('rounded-full border px-3 py-1 text-xs', profile.cosmetics.title === id ? 'border-amber-300 bg-amber-300/15 text-amber-200' : 'border-slate-600 text-slate-300')}
            >
              {t.titles[id]}
            </button>
          ))}
        </div>
        <div className="mt-3 text-[11px] uppercase tracking-wider text-slate-400">{t.frame}</div>
        <div className="mt-1 flex flex-wrap gap-2">
          {['none', ...profile.cosmetics.owned.filter((x) => FRAMES[x] && x !== 'none')].map((id) => (
            <button
              key={id}
              type="button"
              onClick={() => onProfile({ ...profile, cosmetics: { ...profile.cosmetics, frame: id } })}
              className={cls('flex items-center gap-2 rounded-full border px-2 py-1 text-xs', profile.cosmetics.frame === id ? 'border-amber-300 text-amber-200' : 'border-slate-600 text-slate-300')}
            >
              <span className="h-4 w-4 rounded-full" style={{ boxShadow: `0 0 0 2px ${FRAMES[id].ring}, 0 0 8px ${FRAMES[id].glow}` }} />
              {t.frames[id]}
            </button>
          ))}
        </div>
      </section>

      <section>
        <h3 className="lms-display mb-2 text-2xl uppercase text-slate-200">{t.learning}</h3>
        <div className="rounded-2xl bg-[#faf7f2] p-3 text-ink-900 sm:p-5">
          <PlayHub lang={lang as 'en' | 'es'} courses={courses} catalogHref={catalogHref} />
        </div>
      </section>
    </div>
  );
}

/* ───────────────────────── Training ───────────────────────── */

export function Training({
  lang,
  game,
  nextLesson,
  catalogHref,
  autoReview = false,
}: {
  lang: string;
  game: GameState;
  nextLesson: { title: string; href: string; icon: string } | null;
  catalogHref: string;
  /** Open the review straight away (deep link from the out-of-hearts prompt). */
  autoReview?: boolean;
}) {
  const t = rs(lang);
  const g = gs(lang);
  const [mode, setMode] = useState<'review' | 'blitz' | null>(autoReview ? 'review' : null);
  const due = useMemo(() => dueCards(game, Date.now()).length, [game]);
  const deck = Object.keys(game.deck).length;
  return (
    <div className="flex flex-col gap-4">
      <div>
        <div className="lms-display text-4xl uppercase text-slate-50">{t.trainTitle}</div>
        <p className="text-sm text-slate-400">{t.trainBody}</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <button type="button" onClick={() => setMode('review')} className="lms-panel rounded-2xl p-4 text-left hover:bg-slate-800/80">
          <div className="text-3xl" aria-hidden>
            🧠
          </div>
          <div className="lms-display mt-1 text-3xl uppercase text-sky-300">{t.review}</div>
          <div className="text-sm text-slate-300">{t.reviewBody(due)}</div>
        </button>
        <button type="button" onClick={() => setMode('blitz')} disabled={deck < 4} className="lms-panel rounded-2xl p-4 text-left hover:bg-slate-800/80 disabled:opacity-50">
          <div className="text-3xl" aria-hidden>
            ⏱️
          </div>
          <div className="lms-display mt-1 text-3xl uppercase text-amber-300">{t.blitz}</div>
          <div className="text-sm text-slate-300">{deck < 4 ? g.blitzNeed : t.blitzBody}</div>
        </button>
      </div>
      {nextLesson && (
        <a href={nextLesson.href} className="lms-panel flex items-center gap-3 rounded-2xl p-4 hover:bg-slate-800/80">
          <span className="text-3xl" aria-hidden>
            {nextLesson.icon}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[11px] font-bold uppercase tracking-wider text-emerald-300">{t.continueCourse}</span>
            <span className="block truncate text-slate-100">{nextLesson.title}</span>
          </span>
          <span aria-hidden>→</span>
        </a>
      )}
      <a href={catalogHref} className="text-center text-sm text-slate-400 underline underline-offset-4 hover:text-slate-200">
        {t.catalog}
      </a>
      {mode && (
        <Sheet onClose={() => setMode(null)} light>
          <ReviewArena lang={lang as 'en' | 'es'} mode={mode} onClose={() => setMode(null)} />
        </Sheet>
      )}
    </div>
  );
}

/* ───────────────────────── Sheet ───────────────────────── */

export function Sheet({ children, onClose, light = false }: { children: React.ReactNode; onClose: () => void; light?: boolean }) {
  return (
    <div className="fixed inset-0 z-[120] flex items-end justify-center bg-slate-950/80 backdrop-blur-sm sm:items-center sm:p-6" onClick={onClose} role="dialog" aria-modal="true">
      <div
        className={cls(
          'lms-rise relative max-h-[88vh] w-full max-w-lg overflow-y-auto rounded-t-3xl p-4 sm:rounded-3xl sm:p-5',
          light ? 'bg-[#faf7f2] text-ink-900' : 'border border-slate-700/60 bg-slate-950 text-slate-100',
        )}
        onClick={(e) => e.stopPropagation()}
      >
        <button type="button" onClick={onClose} className={cls('absolute right-3 top-3 rounded-full px-2.5 py-1 text-sm', light ? 'bg-ink-100 text-ink-700' : 'bg-slate-800 text-slate-300')} aria-label="Close">
          ✕
        </button>
        <div className="pt-6">{children}</div>
      </div>
    </div>
  );
}
