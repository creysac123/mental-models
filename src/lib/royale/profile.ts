/**
 * Player profile for Last Mind Standing: rank points, career, arsenal,
 * discoveries, nemesis and season-pass claims. Stored on its own key so the
 * learning engine (`mm:game:v1`) stays untouched; matches still pay XP,
 * quests and review cards into that engine through a `match` event.
 */
import {
  FIRST_WIN_RP,
  KILL_RP,
  KILL_RP_CAP,
  MODES,
  PASS_TIER_XP,
  PASS_TIERS,
  SEASON_MODELS,
  TIERS,
  placementPoints,
  type TierDef,
} from '@/lib/royale/config';
import { suggestCallsign } from '@/lib/royale/names';
import type { QuestionBank } from '@/lib/royale/bank';
import type { MatchState, MatchSummary, Profile } from '@/lib/royale/types';

export const PROFILE_KEY = 'mm:royale:v1';
const RECENT_KEY = 'mm:royale:recent';
const FLAGGED_KEY = 'mm:royale:flagged';

export function initialProfile(rand: () => number = Math.random): Profile {
  return {
    v: 1,
    callsign: suggestCallsign(rand),
    rp: 0,
    peakRp: 0,
    stats: {
      matches: 0,
      wins: 0,
      top10: 0,
      kills: 0,
      damage: 0,
      headshots: 0,
      answers: 0,
      correct: 0,
      bestPlacement: 0,
      seconds: 0,
    },
    winStreak: 0,
    lossStreak: 0,
    lastWinDay: null,
    arsenal: {},
    discovered: {},
    regions: {},
    nemesis: null,
    history: [],
    pass: { season: '', claimed: [] },
    cosmetics: { owned: ['none'], title: 'rookie', frame: 'none' },
    mode: 'royale',
  };
}

export function hydrateProfile(raw: unknown): Profile {
  const base = initialProfile();
  if (!raw || typeof raw !== 'object' || (raw as Profile).v !== 1) return base;
  const r = raw as Partial<Profile>;
  return {
    ...base,
    ...r,
    stats: { ...base.stats, ...(r.stats ?? {}) },
    pass: { ...base.pass, ...(r.pass ?? {}) },
    cosmetics: { ...base.cosmetics, ...(r.cosmetics ?? {}) },
  } as Profile;
}

export function loadProfile(): Profile {
  try {
    const raw = localStorage.getItem(PROFILE_KEY);
    if (raw) return hydrateProfile(JSON.parse(raw));
  } catch {
    // Private mode or corrupt JSON: start fresh.
  }
  const p = initialProfile();
  saveProfile(p);
  return p;
}

export function saveProfile(p: Profile): void {
  try {
    localStorage.setItem(PROFILE_KEY, JSON.stringify(p));
  } catch {
    // Storage full or blocked: keep playing in memory.
  }
}

/** Question keys from the last few matches, so the next one leads with fresh ones. */
export function loadRecent(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]') as string[]);
  } catch {
    return new Set();
  }
}

export function saveRecent(keys: string[]): void {
  try {
    const prev = [...loadRecent()];
    const merged = [...prev.filter((k) => !keys.includes(k)), ...keys].slice(-240);
    localStorage.setItem(RECENT_KEY, JSON.stringify(merged));
  } catch {
    // Ignore.
  }
}

/** Questions the player swapped out as unclear: kept out of later matches. */
export function loadFlagged(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(FLAGGED_KEY) ?? '[]') as string[]);
  } catch {
    return new Set();
  }
}

export function flagQuestion(key: string): void {
  try {
    const keys = [...loadFlagged()].filter((k) => k !== key);
    keys.push(key);
    localStorage.setItem(FLAGGED_KEY, JSON.stringify(keys.slice(-500)));
  } catch {
    // Ignore.
  }
}

/* ───────────────────────── Ranks ───────────────────────── */

export interface RankView {
  tier: TierDef;
  index: number;
  /** 3, 2 or 1 (1 is the top division); 0 for the last tier. */
  division: number;
  /** 0..1 progress to the next division. */
  progress: number;
  /** RP needed for the next division (null at the top). */
  nextAt: number | null;
}

export function rankOf(rp: number): RankView {
  let index = 0;
  for (let i = 0; i < TIERS.length; i++) if (rp >= TIERS[i].min) index = i;
  const tier = TIERS[index];
  const nextTier = TIERS[index + 1];
  if (!nextTier) return { tier, index, division: 0, progress: Math.min(1, (rp - tier.min) / 1000), nextAt: null };
  const span = (nextTier.min - tier.min) / 3;
  const step = Math.min(2, Math.floor((rp - tier.min) / span));
  const start = tier.min + step * span;
  return {
    tier,
    index,
    division: 3 - step,
    progress: (rp - start) / span,
    nextAt: Math.round(start + span),
  };
}

export const DIVISION_ROMAN = ['', 'I', 'II', 'III'];

/** Enemy damage multiplier: tougher lobbies as you climb, a softer one after a rough run. */
export function pressureFor(p: Profile): number {
  let x = 0.8 + 0.05 * rankOf(p.rp).index;
  if (p.stats.matches < 3) x *= 0.8;
  if (p.lossStreak >= 3) x *= 0.88;
  if (p.winStreak >= 3) x *= 1.08;
  return Math.round(x * 100) / 100;
}

/* ───────────────────────── Season ───────────────────────── */

export function seasonId(now: number): string {
  const d = new Date(now);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function seasonInfo(now: number, lang: string): { id: string; number: number; name: string; daysLeft: number } {
  const d = new Date(now);
  const id = seasonId(now);
  // Season 1 = January 2026.
  const number = (d.getFullYear() - 2026) * 12 + d.getMonth() + 1;
  const model = SEASON_MODELS[((number - 1) % SEASON_MODELS.length + SEASON_MODELS.length) % SEASON_MODELS.length];
  const end = new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime();
  return { id, number: Math.max(1, number), name: lang === 'es' ? model.es : model.en, daysLeft: Math.max(1, Math.ceil((end - now) / 86_400_000)) };
}

/** Season XP = every XP point earned this calendar month (lessons, reviews and matches all count). */
export function seasonXp(days: Record<string, { xp: number }>, season: string): number {
  let xp = 0;
  for (const [day, st] of Object.entries(days)) if (day.startsWith(season)) xp += st.xp;
  return xp;
}

export function passTier(xp: number): { tier: number; into: number; max: boolean } {
  const tier = Math.min(PASS_TIERS, Math.floor(xp / PASS_TIER_XP));
  return { tier, into: tier >= PASS_TIERS ? PASS_TIER_XP : xp - tier * PASS_TIER_XP, max: tier >= PASS_TIERS };
}

/* ───────────────────────── After a match ───────────────────────── */

export interface MatchOutcome {
  profile: Profile;
  rp: number;
  breakdown: { placement: number; kills: number; firstWin: number; entry: number };
  xp: number;
  firstWin: boolean;
  newModels: string[];
  promoted: boolean;
  demoted: boolean;
  accuracy: number;
}

/** XP the learning engine receives for a match (counts toward streak, daily goal and season). */
export function matchXp(s: MatchState): number {
  const correct = s.log.filter((l) => l.correct).length;
  const p = s.placement ?? MODES[s.mode].players;
  const place = p === 1 ? 60 : p <= 3 ? 35 : p <= 10 ? 20 : p <= 25 ? 8 : 0;
  return 15 + correct * 4 + s.kills * 6 + place;
}

export function dayKey(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function applyMatch(prev: Profile, s: MatchState, bank: QuestionBank, now: number, seconds: number): MatchOutcome {
  const p: Profile = structuredClone(prev);
  const players = MODES[s.mode].players;
  const placement = s.placement ?? players;
  const won = s.stage.k === 'over' && s.stage.won;
  const before = rankOf(p.rp);
  const today = dayKey(now);
  const firstWin = won && p.lastWinDay !== today;

  const breakdown = {
    placement: placementPoints(placement, players),
    kills: Math.min(KILL_RP_CAP, s.kills * KILL_RP),
    firstWin: firstWin ? FIRST_WIN_RP : 0,
    entry: -before.tier.entry,
  };
  // Rapid lobbies are worth half: they are a warm-up, not the ladder.
  const scale = s.mode === 'rapid' ? 0.5 : 1;
  const rp = Math.round((breakdown.placement + breakdown.kills + breakdown.firstWin) * scale) + breakdown.entry;
  p.rp = Math.max(0, p.rp + rp);
  p.peakRp = Math.max(p.peakRp, p.rp);
  const after = rankOf(p.rp);

  const answers = s.log.length;
  const correct = s.log.filter((l) => l.correct).length;
  p.stats.matches += 1;
  if (won) p.stats.wins += 1;
  if (placement <= 10) p.stats.top10 += 1;
  p.stats.kills += s.kills;
  p.stats.damage += s.damage;
  p.stats.headshots += s.headshots;
  p.stats.answers += answers;
  p.stats.correct += correct;
  p.stats.seconds += Math.round(seconds);
  p.stats.bestPlacement = p.stats.bestPlacement ? Math.min(p.stats.bestPlacement, placement) : placement;
  if (won) {
    p.winStreak += 1;
    p.lossStreak = 0;
    p.lastWinDay = today;
  } else if (placement > 10) {
    p.lossStreak += 1;
    p.winStreak = 0;
  } else p.winStreak = 0;

  for (const [topic, w] of Object.entries(s.wstats)) {
    if (topic === '_fists') continue;
    const a = (p.arsenal[topic] ??= { kills: 0, shots: 0, hits: 0 });
    a.kills += w.kills;
    a.shots += w.shots;
    a.hits += w.hits;
  }
  const newModels = s.discovered.filter((t) => !p.discovered[t]);
  for (const t of s.discovered) p.discovered[t] = 1;
  p.regions[s.landing] = (p.regions[s.landing] ?? 0) + 1;

  if (won) p.nemesis = null;
  else if (s.killer && s.killer.bot >= 0) {
    const qkey = s.killer.qi !== null ? (bank.qs[s.killer.qi]?.key ?? null) : null;
    p.nemesis = { name: s.bots[s.killer.bot].name, qkey };
  } else p.nemesis = null;

  const summary: MatchSummary = {
    at: now,
    mode: s.mode,
    placement,
    players,
    kills: s.kills,
    won,
    region: s.landing,
    rp,
    accuracy: answers ? correct / answers : 0,
    seconds: Math.round(seconds),
  };
  p.history.unshift(summary);
  if (p.history.length > 30) p.history.length = 30;

  return {
    profile: p,
    rp,
    breakdown,
    xp: matchXp(s),
    firstWin,
    newModels,
    promoted: after.index > before.index || (after.index === before.index && after.division < before.division),
    demoted: after.index < before.index || (after.index === before.index && after.division > before.division),
    accuracy: summary.accuracy,
  };
}
