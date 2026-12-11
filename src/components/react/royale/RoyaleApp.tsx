/**
 * Last Mind Standing — the game shell on /play: lobby, tabs, match, results.
 *
 * Full screen and dark on purpose: the page stops looking like a course and
 * starts looking like a game. Everything a match earns still flows into the
 * learning engine (XP, streak, quests, review deck), and every weapon gets
 * stronger when you study its course.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FIRST_WIN_RP, MODES, PASS_REWARDS } from '@/lib/royale/config';
import { bankFor } from '@/lib/royale/bank';
import type { Mastery } from '@/lib/royale/match';
import {
  applyMatch,
  dayKey,
  flagQuestion,
  loadFlagged,
  loadProfile,
  loadRecent,
  pressureFor,
  rankOf,
  saveProfile,
  saveRecent,
  seasonId,
  seasonInfo,
  type MatchOutcome,
} from '@/lib/royale/profile';
import { rs } from '@/lib/royale/strings';
import { dispatch, getState, subscribe } from '@/lib/game/store';
import { gs } from '@/lib/game/strings';
import { play } from '@/lib/game/sfx';
import type { GameState, ReviewQuestion } from '@/lib/game/types';
import { Match } from '@/components/react/royale/Match';
import { Results } from '@/components/react/royale/Results';
import { MapView } from '@/components/react/royale/MapView';
import { Arsenal, Career, PassPanel, Training, claimable } from '@/components/react/royale/Panels';
import { Avatar, Bar, RankBadge, cls } from '@/components/react/royale/ui';
import type { HubCourse } from '@/components/react/game/PlayHub';
import type { MatchState, ModeId, Profile, RegionId, TopicMeta } from '@/lib/royale/types';

export interface RoyaleAppProps {
  lang: 'en' | 'es';
  topics: TopicMeta[];
  catalogHref: string;
  homeHref: string;
}

type Tab = 'lobby' | 'arsenal' | 'pass' | 'career' | 'train';
type Screen = 'lobby' | 'match' | 'results';

interface ResultView {
  s: MatchState;
  outcome: MatchOutcome;
  rpBefore: number;
  seconds: number;
}

export function RoyaleApp({ lang, topics, catalogHref, homeHref }: RoyaleAppProps) {
  const t = rs(lang);
  const topicMap = useMemo(() => Object.fromEntries(topics.map((tp) => [tp.slug, tp])) as Record<string, TopicMeta>, [topics]);
  const regionTopics = useMemo(() => {
    const out = {} as Record<RegionId, string[]>;
    for (const tp of topics) (out[tp.region] ??= []).push(tp.slug);
    return out;
  }, [topics]);
  const courses = useMemo<HubCourse[]>(
    () => topics.map((tp) => ({ slug: tp.slug, title: tp.title, icon: tp.icon, href: tp.href, lessons: tp.lessons })),
    [topics],
  );

  const [profile, setProfile] = useState<Profile | null>(null);
  const [game, setGame] = useState<GameState | null>(null);
  const [screen, setScreen] = useState<Screen>('lobby');
  const [tab, setTab] = useState<Tab>('lobby');
  const [matchKey, setMatchKey] = useState(0);
  const [result, setResult] = useState<ResultView | null>(null);
  const [openReview, setOpenReview] = useState(false);
  const recentRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    let p = loadProfile();
    const sid = seasonId(Date.now());
    if (p.pass.season !== sid) {
      p = { ...p, pass: { season: sid, claimed: [] } };
      saveProfile(p);
    }
    setProfile(p);
    setGame(getState());
    // Deep links from the rest of the site: /play#review, #pass, #arsenal, #career, #train.
    const hash = location.hash.slice(1);
    const linked: Record<string, Tab> = { review: 'train', train: 'train', pass: 'pass', arsenal: 'arsenal', career: 'career' };
    if (linked[hash]) {
      setTab(linked[hash]);
      setOpenReview(hash === 'review');
      history.replaceState(null, '', location.pathname + location.search);
    }
    const unsub = subscribe((st) => setGame(st));
    const root = document.documentElement;
    const prev = root.style.overflow;
    root.style.overflow = 'hidden';
    return () => {
      unsub();
      root.style.overflow = prev;
    };
  }, []);

  const mastery = useCallback(
    (slug: string): Mastery => {
      const g = getState();
      return { lessons: g.topics[slug]?.lessons ?? 0, total: topicMap[slug]?.lessons.length ?? 0, exam: !!g.examsPaid[slug] };
    },
    [topicMap],
  );

  const updateProfile = useCallback((p: Profile) => {
    saveProfile(p);
    setProfile(p);
  }, []);

  const start = useCallback(
    (mode: ModeId) => {
      if (!profile) return;
      if (profile.mode !== mode) updateProfile({ ...profile, mode });
      recentRef.current = new Set([...loadRecent(), ...loadFlagged()]);
      setResult(null);
      setScreen('match');
      setMatchKey((k) => k + 1);
      play('whoosh');
      try {
        if (matchMedia('(pointer: coarse)').matches && !document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {});
      } catch {
        // Fullscreen is optional.
      }
    },
    [profile, updateProfile],
  );

  const onEnd = useCallback(
    (s: MatchState, seconds: number) => {
      if (!profile) return;
      const bank = bankFor(lang);
      const outcome = applyMatch(profile, s, bank, Date.now(), seconds);
      updateProfile(outcome.profile);
      const seen = new Set<number>();
      const missed: { key: string; q: ReviewQuestion }[] = [];
      for (const l of s.log) {
        if (l.correct || seen.has(l.qi)) continue;
        seen.add(l.qi);
        const q = bank.qs[l.qi];
        if (!q) continue;
        const href = topicMap[q.s]?.lessons.find((x) => x.slug === q.ls)?.href ?? topicMap[q.s]?.href ?? '/';
        missed.push({
          key: `lms:${q.key}`,
          q: { question: q.q, options: q.o, correct: [q.c], explanation: q.e, topic: q.s, lesson: q.ls, href },
        });
      }
      const correct = s.log.filter((l) => l.correct).length;
      dispatch({
        type: 'match',
        xp: outcome.xp,
        answers: s.log.length,
        correct,
        kills: s.kills,
        placement: s.placement ?? MODES[s.mode].players,
        won: s.stage.k === 'over' && s.stage.won,
        missed,
      });
      saveRecent(s.log.map((l) => bank.qs[l.qi]?.key).filter((k): k is string => !!k));
      setResult({ s, outcome, rpBefore: profile.rp, seconds });
      setScreen('results');
    },
    [profile, lang, topicMap, updateProfile],
  );

  const claim = useCallback(
    (tier: number) => {
      if (!profile || profile.pass.claimed.includes(tier)) return;
      const rw = PASS_REWARDS[tier - 1];
      const p: Profile = { ...profile, pass: { ...profile.pass, claimed: [...profile.pass.claimed, tier] } };
      if (rw.kind === 'gems') dispatch({ type: 'grant', gems: rw.n, chests: 0, reason: 'pass' });
      else if (rw.kind === 'chest') dispatch({ type: 'grant', gems: 0, chests: rw.n, reason: 'pass' });
      else if (!p.cosmetics.owned.includes(rw.id)) p.cosmetics = { ...p.cosmetics, owned: [...p.cosmetics.owned, rw.id] };
      play('coin');
      updateProfile(p);
    },
    [profile, updateProfile],
  );

  if (!profile || !game) {
    return (
      <div className="lms fixed inset-0 z-[100] grid place-items-center">
        <div className="lms-display text-4xl uppercase text-slate-300">{t.loading}</div>
      </div>
    );
  }

  return (
    <div className="lms fixed inset-0 z-[100] flex flex-col">
      {screen === 'match' && (
        <Match
          key={matchKey}
          lang={lang}
          mode={profile.mode}
          topics={topicMap}
          regionTopics={regionTopics}
          mastery={mastery}
          callsign={profile.callsign}
          pressure={pressureFor(profile)}
          nemesis={profile.nemesis}
          recent={recentRef.current}
          known={profile.discovered}
          onEnd={onEnd}
          onQuit={() => setScreen('lobby')}
          onFlag={flagQuestion}
        />
      )}
      {screen === 'results' && result && (
        <Results
          lang={lang}
          s={result.s}
          outcome={result.outcome}
          bank={bankFor(lang)}
          topics={topicMap}
          rpBefore={result.rpBefore}
          seconds={result.seconds}
          onAgain={() => start(profile.mode)}
          onLobby={() => {
            setScreen('lobby');
            setTab('lobby');
          }}
        />
      )}
      {screen === 'lobby' && (
        <>
          <Header lang={lang} profile={profile} game={game} homeHref={homeHref} />
          <div className="min-h-0 flex-1 overflow-y-auto">
            <div className="mx-auto w-full max-w-3xl px-4 pb-8 pt-2">
              {tab === 'lobby' && (
                <LobbyHome
                  lang={lang}
                  profile={profile}
                  game={game}
                  total={topics.length}
                  onMode={(m) => updateProfile({ ...profile, mode: m })}
                  onPlay={() => start(profile.mode)}
                  onTab={setTab}
                />
              )}
              {tab === 'arsenal' && <Arsenal lang={lang} topics={topicMap} regionTopics={regionTopics} profile={profile} game={game} mastery={mastery} />}
              {tab === 'pass' && <PassPanel lang={lang} profile={profile} game={game} onClaim={claim} />}
              {tab === 'career' && <Career lang={lang} profile={profile} courses={courses} catalogHref={catalogHref} onProfile={updateProfile} />}
              {tab === 'train' && (
                <Training lang={lang} game={game} nextLesson={nextLesson(topics, game)} catalogHref={catalogHref} autoReview={openReview} />
              )}
            </div>
          </div>
          <Nav lang={lang} tab={tab} onTab={setTab} passBadge={claimable(profile, game)} />
        </>
      )}
    </div>
  );
}

function nextLesson(topics: TopicMeta[], game: GameState): { title: string; href: string; icon: string } | null {
  // Continue where you are, else the first unfinished lesson in ladder order.
  const started = topics.filter((tp) => game.topics[tp.slug]?.lessons).sort((a, b) => (game.topics[b.slug]?.lastAt ?? 0) - (game.topics[a.slug]?.lastAt ?? 0));
  for (const tp of [...started, ...topics]) {
    const l = tp.lessons.find((x) => !game.lessonsPaid[`${tp.slug}/${x.slug}`]);
    if (l) return { title: `${tp.short} · ${l.title}`, href: l.href, icon: tp.icon };
  }
  return null;
}

/* ───────────────────────── Chrome ───────────────────────── */

function Header({ lang, profile, game, homeHref }: { lang: string; profile: Profile; game: GameState; homeHref: string }) {
  const t = rs(lang);
  const sound = game.settings.sound;
  return (
    <div className="flex items-center gap-2 border-b border-slate-800/80 bg-slate-950/60 px-3 py-2 backdrop-blur">
      <a href={homeHref} className="rounded-lg px-2 py-1 text-sm text-slate-400 hover:bg-slate-800 hover:text-slate-200" aria-label={t.back}>
        ←
      </a>
      <Avatar name={profile.callsign} frame={profile.cosmetics.frame} size={34} />
      <div className="min-w-0 flex-1 leading-tight">
        <div className="truncate text-sm font-semibold text-slate-100">{profile.callsign}</div>
        <div className="truncate text-[11px] text-amber-300/90">{t.titles[profile.cosmetics.title] ?? t.titles.rookie}</div>
      </div>
      <span className="flex items-center gap-1 rounded-full bg-slate-900 px-2.5 py-1 text-sm" title="Streak">
        🔥<b className="text-orange-300">{game.streak.current}</b>
      </span>
      <span className="flex items-center gap-1 rounded-full bg-slate-900 px-2.5 py-1 text-sm" title="Gems">
        💎<b className="text-sky-300">{game.gems}</b>
      </span>
      <button
        type="button"
        onClick={() => dispatch({ type: 'settings', patch: { sound: !sound } })}
        className="rounded-full bg-slate-900 px-2.5 py-1 text-sm"
        aria-label={t.sound}
        aria-pressed={sound}
      >
        {sound ? '🔊' : '🔇'}
      </button>
    </div>
  );
}

function Nav({ lang, tab, onTab, passBadge }: { lang: string; tab: Tab; onTab: (t: Tab) => void; passBadge: number }) {
  const t = rs(lang);
  const items: [Tab, string][] = [
    ['lobby', '🪂'],
    ['arsenal', '🧰'],
    ['pass', '🎟️'],
    ['career', '📊'],
    ['train', '🎯'],
  ];
  return (
    <nav className="border-t border-slate-800/80 bg-slate-950/90 pb-[env(safe-area-inset-bottom)] backdrop-blur">
      <div className="mx-auto flex max-w-3xl">
        {items.map(([id, icon]) => (
          <button
            key={id}
            type="button"
            onClick={() => onTab(id)}
            className={cls('relative flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] uppercase tracking-wider', tab === id ? 'text-amber-300' : 'text-slate-400 hover:text-slate-200')}
            aria-current={tab === id ? 'page' : undefined}
          >
            <span className="text-xl" aria-hidden>
              {icon}
            </span>
            {t.tabs[id]}
            {id === 'pass' && passBadge > 0 && (
              <span className="absolute right-[calc(50%-1.6rem)] top-1 grid h-4 min-w-4 place-items-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white">{passBadge}</span>
            )}
            {tab === id && <span className="absolute inset-x-6 top-0 h-0.5 rounded bg-amber-300" />}
          </button>
        ))}
      </div>
    </nav>
  );
}

function LobbyHome({
  lang,
  profile,
  game,
  total,
  onMode,
  onPlay,
  onTab,
}: {
  lang: string;
  profile: Profile;
  game: GameState;
  total: number;
  onMode: (m: ModeId) => void;
  onPlay: () => void;
  onTab: (t: Tab) => void;
}) {
  const t = rs(lang);
  const g = gs(lang);
  const info = seasonInfo(Date.now(), lang);
  const rank = rankOf(profile.rp);
  const wonToday = profile.lastWinDay === dayKey(Date.now());
  const discovered = Object.keys(profile.discovered).length;
  const pass = claimable(profile, game);
  return (
    <div className="flex flex-col gap-4">
      {/* Hero */}
      <div className="relative overflow-hidden rounded-3xl border border-slate-800 bg-slate-950/60 p-5 pb-6">
        <div className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 opacity-25 sm:-right-10">
          <MapView lang={lang} labels={false} className="h-full w-full" />
        </div>
        <div className="relative">
          <div className="text-[11px] font-bold uppercase tracking-[0.25em] text-sky-300">
            {t.season(info.number, info.name)} · {t.daysLeft(info.daysLeft)}
          </div>
          <h1
            className="lms-display mt-2 bg-gradient-to-b from-white via-slate-100 to-amber-300 bg-clip-text text-6xl uppercase text-transparent sm:text-7xl"
            style={{ filter: 'drop-shadow(0 4px 24px rgb(251 191 36 / 0.25))' }}
          >
            {t.name}
          </h1>
          <p className="mt-2 max-w-md text-sm text-slate-300">{t.tagline}</p>
          <div className="mt-4 flex flex-wrap items-center gap-4">
            <RankBadge rp={profile.rp} lang={lang} size={50} />
            <div className="min-w-[8rem] flex-1">
              <Bar value={rank.progress * 100} color={rank.tier.color} height={6} />
            </div>
          </div>
        </div>
      </div>

      {/* Revenge */}
      {profile.nemesis && (
        <div className="lms-pop flex items-start gap-3 rounded-2xl border border-rose-500/50 bg-rose-950/40 p-3">
          <span className="text-2xl" aria-hidden>
            ☠️
          </span>
          <div>
            <div className="lms-display text-2xl uppercase text-rose-300">{t.revengeTitle}</div>
            <div className="text-sm text-rose-100/90">{t.revengeBody(profile.nemesis.name)}</div>
          </div>
        </div>
      )}

      {/* Mode + Play */}
      <div className="grid grid-cols-2 gap-2">
        {(['royale', 'rapid'] as ModeId[]).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => onMode(m)}
            className={cls(
              'rounded-2xl border p-3 text-left transition',
              profile.mode === m ? 'border-amber-300 bg-amber-300/10' : 'border-slate-700 bg-slate-900/60 hover:border-slate-500',
            )}
            aria-pressed={profile.mode === m}
          >
            <div className={cls('lms-display text-3xl uppercase leading-none', profile.mode === m ? 'text-amber-300' : 'text-slate-200')}>{t.modes[m].name}</div>
            <div className="mt-1 text-xs text-slate-400">
              {t.modes[m].blurb} · {t.minutes(MODES[m].minutes)}
            </div>
          </button>
        ))}
      </div>
      <button type="button" onClick={onPlay} className="lms-cta lms-display rounded-3xl py-4 text-6xl uppercase tracking-wide" autoFocus>
        {t.play}
      </button>
      <div className="-mt-2 flex flex-wrap justify-center gap-x-4 gap-y-1 text-center text-xs">
        {!wonToday && <span className="text-amber-200">🏆 {t.firstWin(FIRST_WIN_RP)}</span>}
        {profile.stats.matches < 3 && <span className="text-sky-300">🛡 {t.rookie}</span>}
      </div>

      {/* Missions */}
      <section className="lms-panel rounded-2xl p-4">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="lms-display text-2xl uppercase text-slate-100">{t.missions}</h2>
          <span className="text-[11px] text-slate-500">{g.questsReset}</span>
        </div>
        <ul className="grid gap-2">
          {game.quests.items.map((q) => {
            const fn = g.quest[q.id] as (n: number) => string;
            return (
              <li key={q.id} className={cls('rounded-xl px-3 py-2', q.claimed ? 'bg-emerald-500/10' : 'bg-slate-900/70')}>
                <div className="flex items-center justify-between gap-2 text-sm">
                  <span className={q.claimed ? 'text-emerald-300' : 'text-slate-100'}>
                    {q.claimed ? '✓ ' : ''}
                    {fn(q.target)}
                  </span>
                  <span className="text-xs text-slate-400">
                    {Math.min(q.progress, q.target)}/{q.target}
                  </span>
                </div>
                <Bar value={q.progress} max={q.target} color={q.claimed ? '#34d399' : '#fbbf24'} height={4} className="mt-1.5" />
              </li>
            );
          })}
        </ul>
      </section>

      {/* Shortcuts */}
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={() => onTab('pass')} className="lms-panel relative rounded-2xl p-3 text-left hover:bg-slate-800/80">
          <div className="text-[11px] uppercase tracking-wider text-slate-400">{t.passTitle}</div>
          <div className="lms-display text-2xl text-amber-300">🎟️ {pass > 0 ? `${t.claim} ×${pass}` : t.tabs.pass}</div>
        </button>
        <button type="button" onClick={() => onTab('arsenal')} className="lms-panel rounded-2xl p-3 text-left hover:bg-slate-800/80">
          <div className="text-[11px] uppercase tracking-wider text-slate-400">{t.arsenalTitle}</div>
          <div className="lms-display text-2xl text-emerald-300">🧰 {t.discovered(discovered, total)}</div>
        </button>
      </div>
    </div>
  );
}

export default RoyaleApp;
