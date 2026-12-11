/**
 * Game rules: tunable numbers, the level curve, achievements, quests and
 * chest odds. Everything here is data — the reducer in `engine.ts` reads it.
 */
import type { ChestRarity, QuestId } from '@/lib/game/types';

export const MAX_HEARTS = 5;
/** One heart regenerates every 20 minutes. */
export const HEART_REGEN_MS = 20 * 60 * 1000;
export const MAX_FREEZES = 2;
export const FREEZE_COST = 120;
export const HEARTS_COST = 60;
/** Comeback / first-lesson-of-the-day boost length. */
export const BOOST_MS = 15 * 60 * 1000;

export const XP = {
  correct: 10,
  /** Final exams have 20–30 questions, so each pays half. */
  examCorrect: 5,
  pretestCorrect: 5,
  retryCorrect: 2,
  card: 2,
  lesson: 30,
  perfect: 20,
  newCourse: 20,
  exam: 120,
  course: 250,
  review: 8,
  reflect: 15,
  blitzPerPoint: 3,
} as const;

/** Combo multiplier: 3 in a row ×1.2, 5 ×1.5, 10 ×2. */
export function comboMultiplier(combo: number): number {
  if (combo >= 10) return 2;
  if (combo >= 5) return 1.5;
  if (combo >= 3) return 1.2;
  return 1;
}

/** Total XP needed to *reach* `level` (level 1 needs 0). */
export function xpForLevel(level: number): number {
  return 25 * level * (level - 1);
}

export function levelFromXp(xp: number): number {
  // Solve 25 L (L-1) <= xp for the largest integer L.
  let level = Math.floor((1 + Math.sqrt(1 + (4 * xp) / 25)) / 2);
  while (xpForLevel(level + 1) <= xp) level += 1;
  while (level > 1 && xpForLevel(level) > xp) level -= 1;
  return Math.max(1, level);
}

export function levelProgress(xp: number): { level: number; into: number; span: number; pct: number } {
  const level = levelFromXp(xp);
  const base = xpForLevel(level);
  const span = xpForLevel(level + 1) - base;
  const into = xp - base;
  return { level, into, span, pct: Math.min(100, Math.round((into / span) * 100)) };
}

/** Rank titles, one per 5 levels. Index = floor((level-1)/5). */
export const RANKS = {
  en: [
    'Curious Mind',
    'Apprentice Thinker',
    'Model Collector',
    'Pattern Spotter',
    'Lattice Builder',
    'Systems Thinker',
    'Strategist',
    'Polymath',
    'Sage',
    'Grand Latticeweaver',
  ],
  es: [
    'Mente curiosa',
    'Pensador aprendiz',
    'Coleccionista de modelos',
    'Detector de patrones',
    'Constructor de celosías',
    'Pensador sistémico',
    'Estratega',
    'Polímata',
    'Sabio',
    'Gran tejedor de la celosía',
  ],
} as const;

export function rankTitle(level: number, lang: 'en' | 'es'): string {
  const list = RANKS[lang];
  return list[Math.min(list.length - 1, Math.floor((level - 1) / 5))];
}

/** Course mastery ranks (SkillTree-style), from % of lessons finished. */
export function masteryRank(done: number, total: number): number {
  if (total <= 0 || done <= 0) return 0;
  const pct = done / total;
  if (pct >= 1) return 5;
  if (pct >= 0.75) return 4;
  if (pct >= 0.5) return 3;
  if (pct >= 0.25) return 2;
  return 1;
}

/* ───────────────────────── Achievements ───────────────────────── */

export type StatKey =
  | 'correct'
  | 'bestCombo'
  | 'streak'
  | 'lessons'
  | 'courses'
  | 'examsPassed'
  | 'perfectLessons'
  | 'reviews'
  | 'reflections'
  | 'topics'
  | 'chests'
  | 'level'
  | 'blitzBest'
  | 'zeroHeartRecoveries'
  | 'matches'
  | 'wins'
  | 'kills';

export interface AchievementDef {
  id: string;
  icon: string;
  stat: StatKey;
  /** Ascending targets; reaching tiers[i] grants tier i+1. */
  tiers: number[];
  /** Hidden until earned. */
  secret?: boolean;
}

export const TIER_NAMES = {
  en: ['Bronze', 'Silver', 'Gold', 'Diamond'],
  es: ['Bronce', 'Plata', 'Oro', 'Diamante'],
} as const;

export const ACHIEVEMENTS: AchievementDef[] = [
  { id: 'sharp', icon: '🎯', stat: 'correct', tiers: [10, 100, 500, 2000] },
  { id: 'combo', icon: '⚡', stat: 'bestCombo', tiers: [5, 10, 20, 40] },
  { id: 'streak', icon: '🔥', stat: 'streak', tiers: [3, 7, 30, 100] },
  { id: 'scholar', icon: '📘', stat: 'lessons', tiers: [1, 10, 50, 250] },
  { id: 'master', icon: '🏛️', stat: 'courses', tiers: [1, 5, 20, 60] },
  { id: 'examAce', icon: '🎓', stat: 'examsPassed', tiers: [1, 5, 20, 60] },
  { id: 'perfect', icon: '💎', stat: 'perfectLessons', tiers: [1, 10, 50, 150] },
  { id: 'memory', icon: '🧠', stat: 'reviews', tiers: [10, 100, 500, 2000] },
  { id: 'reflect', icon: '✍️', stat: 'reflections', tiers: [1, 10, 50, 150] },
  { id: 'polymath', icon: '🕸️', stat: 'topics', tiers: [3, 10, 30, 70] },
  { id: 'climber', icon: '⛰️', stat: 'level', tiers: [5, 15, 30, 50] },
  { id: 'blitz', icon: '⏱️', stat: 'blitzBest', tiers: [5, 10, 15, 25] },
  { id: 'champion', icon: '👑', stat: 'wins', tiers: [1, 5, 25, 100] },
  { id: 'hunter', icon: '☠️', stat: 'kills', tiers: [10, 50, 250, 1000] },
  { id: 'veteran', icon: '🪂', stat: 'matches', tiers: [1, 10, 50, 200] },
  { id: 'lucky', icon: '🎁', stat: 'chests', tiers: [1, 10, 50, 200], secret: true },
  { id: 'phoenix', icon: '🐦‍🔥', stat: 'zeroHeartRecoveries', tiers: [1, 5], secret: true },
];

/* ───────────────────────── Daily quests ───────────────────────── */

export interface QuestDef {
  id: QuestId;
  targets: number[];
  gems: number;
}

export const QUESTS: QuestDef[] = [
  { id: 'xp', targets: [40, 80, 150], gems: 15 },
  { id: 'correct', targets: [8, 15, 25], gems: 15 },
  { id: 'combo', targets: [5, 8, 12], gems: 20 },
  { id: 'lessons', targets: [1, 2, 3], gems: 20 },
  { id: 'review', targets: [5, 10], gems: 15 },
  { id: 'perfect', targets: [1], gems: 25 },
  { id: 'reflect', targets: [1], gems: 15 },
  { id: 'cards', targets: [10, 20, 35], gems: 10 },
  { id: 'matches', targets: [1, 2, 3], gems: 15 },
  { id: 'kills', targets: [3, 6, 10], gems: 20 },
  { id: 'top10', targets: [1, 2], gems: 25 },
];

/** Quests that pull you into Last Mind Standing; each day has one. */
export const BATTLE_QUESTS: QuestId[] = ['matches', 'kills', 'top10'];

export const QUEST_ALL_BONUS = 40;

/* ───────────────────────── Chests ───────────────────────── */

/** Published odds (Gami.Fied publishes mystery-box odds; so do we). */
export const CHEST_ODDS: { rarity: ChestRarity; p: number }[] = [
  { rarity: 'common', p: 0.68 },
  { rarity: 'rare', p: 0.24 },
  { rarity: 'epic', p: 0.07 },
  { rarity: 'legendary', p: 0.01 },
];

export function rollChest(roll: number): { rarity: ChestRarity; gems: number; xp: number; extra?: 'freeze' | 'hearts' } {
  let acc = 0;
  let rarity: ChestRarity = 'common';
  for (const o of CHEST_ODDS) {
    acc += o.p;
    if (roll < acc) {
      rarity = o.rarity;
      break;
    }
  }
  // Second-level spread inside the tier, derived from the same roll.
  const frac = (roll * 997) % 1;
  switch (rarity) {
    case 'common':
      return { rarity, gems: 8 + Math.round(frac * 12), xp: 0 };
    case 'rare':
      return { rarity, gems: 25 + Math.round(frac * 20), xp: 20 };
    case 'epic':
      return { rarity, gems: 70, xp: 50, extra: frac < 0.5 ? 'freeze' : 'hearts' };
    default:
      return { rarity, gems: 300, xp: 150, extra: 'freeze' };
  }
}
