/**
 * Last Mind Standing — tuning tables.
 *
 * Every number a designer would want to tweak lives here: the map, the modes
 * (players, phases, how fast the Noise closes), weapon classes, armour, loot
 * odds, ranks and the season pass. `match.ts` reads these and stays generic.
 */
import type { ModeId, Rarity, RegionId } from '@/lib/royale/types';

/* ───────────────────────── Map ───────────────────────── */

export interface RegionDef {
  id: RegionId;
  icon: string;
  color: string;
  /** Seed point of the region on the 1000×1000 map. */
  x: number;
  y: number;
  name: { en: string; es: string };
  /** One word for small screens. */
  short: { en: string; es: string };
}

/** Course tags (first tag wins) → map region. */
export const TAG_REGION: Record<string, RegionId> = {
  foundations: 'plaza',
  'problem-solving': 'plaza',
  'decision-making': 'delta',
  probability: 'peaks',
  psychology: 'bayou',
  economics: 'docks',
  strategy: 'ridge',
  'systems-thinking': 'works',
  'science-engineering': 'works',
  'biology-evolution': 'wilds',
};

export const REGIONS: RegionDef[] = [
  { id: 'plaza', icon: '🧱', color: '#cbd5e1', x: 505, y: 495, name: { en: 'First Principles Plaza', es: 'Plaza de los Primeros Principios' }, short: { en: 'Plaza', es: 'Plaza' } },
  { id: 'wilds', icon: '🧬', color: '#4ade80', x: 470, y: 225, name: { en: 'Evolution Wilds', es: 'Selva de la Evolución' }, short: { en: 'Wilds', es: 'Selva' } },
  { id: 'bayou', icon: '🧠', color: '#f472b6', x: 720, y: 330, name: { en: 'Bias Bayou', es: 'Pantano de los Sesgos' }, short: { en: 'Bayou', es: 'Pantano' } },
  { id: 'docks', icon: '⚓', color: '#fbbf24', x: 775, y: 590, name: { en: 'Market Docks', es: 'Muelles del Mercado' }, short: { en: 'Docks', es: 'Muelles' } },
  { id: 'works', icon: '⚙️', color: '#fb923c', x: 610, y: 775, name: { en: 'Systems Works', es: 'Fundición de Sistemas' }, short: { en: 'Works', es: 'Fundición' } },
  { id: 'ridge', icon: '♟️', color: '#f87171', x: 360, y: 760, name: { en: 'Strategy Ridge', es: 'Cresta de la Estrategia' }, short: { en: 'Ridge', es: 'Cresta' } },
  { id: 'delta', icon: '🧭', color: '#2dd4bf', x: 225, y: 545, name: { en: 'Decision Delta', es: 'Delta de las Decisiones' }, short: { en: 'Delta', es: 'Delta' } },
  { id: 'peaks', icon: '🎲', color: '#60a5fa', x: 280, y: 300, name: { en: 'Probability Peaks', es: 'Picos de la Probabilidad' }, short: { en: 'Peaks', es: 'Picos' } },
];

export const REGION_BY_ID = Object.fromEntries(REGIONS.map((r) => [r.id, r])) as Record<RegionId, RegionDef>;

/** Nearest region seed (= the Voronoi cell that contains the point). */
export function regionAt(x: number, y: number): RegionId {
  let best = REGIONS[0];
  let bestD = Infinity;
  for (const r of REGIONS) {
    const d = (r.x - x) ** 2 + (r.y - y) ** 2;
    if (d < bestD) {
      bestD = d;
      best = r;
    }
  }
  return best.id;
}

/** Island outline: a deterministic wobbly circle (polygon, 72 points). */
export const ISLAND: [number, number][] = Array.from({ length: 72 }, (_, i) => {
  const a = (i / 72) * Math.PI * 2;
  const r = 400 * (1 + 0.07 * Math.sin(3 * a + 0.4) + 0.05 * Math.sin(5 * a + 1.3) + 0.03 * Math.sin(9 * a + 2.1));
  return [500 + r * Math.cos(a), 500 + r * Math.sin(a)];
});

/** Clip a polygon to the half-plane closer to `a` than to `b` (Sutherland–Hodgman). */
function clipCloser(poly: [number, number][], a: RegionDef, b: RegionDef): [number, number][] {
  const nx = b.x - a.x;
  const ny = b.y - a.y;
  const c = (b.x * b.x + b.y * b.y - a.x * a.x - a.y * a.y) / 2;
  const inside = (p: [number, number]) => p[0] * nx + p[1] * ny <= c;
  const out: [number, number][] = [];
  for (let i = 0; i < poly.length; i++) {
    const cur = poly[i];
    const prev = poly[(i + poly.length - 1) % poly.length];
    const ci = inside(cur);
    const pi = inside(prev);
    if (ci !== pi) {
      const d1 = prev[0] * nx + prev[1] * ny - c;
      const d2 = cur[0] * nx + cur[1] * ny - c;
      const tt = d1 / (d1 - d2);
      out.push([prev[0] + (cur[0] - prev[0]) * tt, prev[1] + (cur[1] - prev[1]) * tt]);
    }
    if (ci) out.push(cur);
  }
  return out;
}

/** Region polygons (Voronoi cells clipped to the island). */
export const REGION_CELLS: Record<RegionId, [number, number][]> = Object.fromEntries(
  REGIONS.map((r) => {
    let poly = ISLAND.slice();
    for (const o of REGIONS) if (o.id !== r.id) poly = clipCloser(poly, r, o);
    return [r.id, poly];
  }),
) as Record<RegionId, [number, number][]>;

/** Point-in-island test (ray casting). */
export function onIsland(x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = ISLAND.length - 1; i < ISLAND.length; j = i++) {
    const [xi, yi] = ISLAND[i];
    const [xj, yj] = ISLAND[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/* ───────────────────────── Modes ───────────────────────── */

export interface PhaseDef {
  /** Active seconds before the Noise closes. */
  dur: number;
  /** Players left when the phase ends. */
  endAlive: number;
  /** Base damage an enemy deals per hit. */
  dmg: number;
  /** Noise damage if you are caught outside the Signal. */
  noise: number;
  /** Signal radius during this phase. */
  r: number;
  /** Chance an enemy wears armour level 1/2/3. */
  armor: [number, number, number];
  /** Chance a question comes from a final exam. */
  exam: number;
}

export interface ModeDef {
  id: ModeId;
  players: number;
  phases: PhaseDef[];
  /** Enemies you must beat in the final circle. */
  finalists: number;
  finalDmg: number;
  /** Noise damage per exchange in the final circle. */
  finalTick: number;
  /** Phase indices where a supply drop lands. */
  airdrops: number[];
  minutes: number;
}

export const MODES: Record<ModeId, ModeDef> = {
  royale: {
    id: 'royale',
    players: 100,
    minutes: 7,
    phases: [
      { dur: 50, endAlive: 62, dmg: 21, noise: 12, r: 330, armor: [0.3, 0.05, 0], exam: 0.05 },
      { dur: 45, endAlive: 38, dmg: 25, noise: 16, r: 235, armor: [0.5, 0.2, 0], exam: 0.15 },
      { dur: 40, endAlive: 22, dmg: 29, noise: 20, r: 160, armor: [0.45, 0.35, 0.05], exam: 0.3 },
      { dur: 35, endAlive: 12, dmg: 33, noise: 26, r: 105, armor: [0.3, 0.5, 0.15], exam: 0.45 },
      { dur: 30, endAlive: 6, dmg: 37, noise: 32, r: 65, armor: [0.15, 0.55, 0.3], exam: 0.55 },
    ],
    finalists: 3,
    finalDmg: 38,
    finalTick: 5,
    airdrops: [1, 3],
  },
  rapid: {
    id: 'rapid',
    players: 30,
    minutes: 4,
    phases: [
      { dur: 40, endAlive: 16, dmg: 23, noise: 14, r: 260, armor: [0.4, 0.1, 0], exam: 0.1 },
      { dur: 35, endAlive: 8, dmg: 29, noise: 20, r: 150, armor: [0.45, 0.35, 0.05], exam: 0.3 },
      { dur: 30, endAlive: 4, dmg: 35, noise: 28, r: 80, armor: [0.25, 0.5, 0.2], exam: 0.5 },
    ],
    finalists: 2,
    finalDmg: 36,
    finalTick: 5,
    airdrops: [1],
  },
};

/* ───────────────────────── Combat ───────────────────────── */

export const MAX_HP = 100;
export const ENEMY_HP = 100;

/** Weapon class by course difficulty: beginner → expert. */
export const WEAPON_CLASS = [
  { dmg: 56, clock: 2, name: { en: 'Sidearm', es: 'Pistola' } },
  { dmg: 64, clock: 1, name: { en: 'Carbine', es: 'Carabina' } },
  { dmg: 74, clock: 0, name: { en: 'Marksman', es: 'Tirador' } },
  { dmg: 86, clock: -1, name: { en: 'Heavy', es: 'Pesada' } },
] as const;

/** Bare hands until you loot a model: low damage, questions from where you stand. */
export const FIST_DMG = 34;

export const RARITY_MULT: Record<Rarity, number> = { common: 1, rare: 1.12, epic: 1.25, legendary: 1.4 };
export const RARITY_ORDER: Rarity[] = ['common', 'rare', 'epic', 'legendary'];
export const RARITY_COLOR: Record<Rarity, string> = {
  common: '#a3a3a3',
  rare: '#3b82f6',
  epic: '#a855f7',
  legendary: '#f59e0b',
};

/** Damage reduction by armour level (vest for hits, helmet for headshots). */
export const VEST_REDUCTION = [0, 0.2, 0.32, 0.45];
export const HELMET_REDUCTION = [0, 0.25, 0.4, 0.55];
export const ENEMY_ARMOR_REDUCTION = [0, 0.2, 0.32, 0.45];

export const HEADSHOT_MULT = 1.85;
/** Answer inside this share of the shot clock for a headshot. */
export const HEADSHOT_WINDOW = 0.4;
/** Timing out lets the enemy line up a headshot on you. */
export const TIMEOUT_MULT = 1.5;

/** Mastery from studying a course upgrades its weapon. */
/** Studying the course adds up to this much damage, spread evenly over its lessons. */
export const MASTERY_DMG_MAX = 28;
export const EXAM_GOLD_DMG = 10;

export const HEAL = { bandage: 20, medkit: 100, focus: 15 } as const;
export const FOCUS_EXCHANGES = 3;
export const FOCUS_DMG = 1.15;
export const FOCUS_CLOCK_MS = 2500;
export const SECOND_WIND_HP = 35;

/** Shot clock in ms from the amount of reading a question needs. */
export function clockFor(words: number, bonusS = 0, phase = 0): number {
  const s = Math.min(30, Math.max(10, 6 + words * 0.23)) * (1 - 0.03 * phase) + bonusS;
  return Math.round(s * 1000);
}

/* ───────────────────────── Loot ───────────────────────── */

export const RARITY_ODDS: [Rarity, number][] = [
  ['common', 0.55],
  ['rare', 0.28],
  ['epic', 0.13],
  ['legendary', 0.04],
];

export const CRATE_ITEMS: [string, number][] = [
  ['weapon', 0.34],
  ['vest', 0.16],
  ['helmet', 0.14],
  ['bandage', 0.2],
  ['medkit', 0.07],
  ['focus', 0.09],
];

/** Chance a hot / warm / quiet landing starts with an enemy on you. */
export const LANDING_FIGHT = { hot: 0.85, warm: 0.45, quiet: 0.12 };
export const SEARCH_AMBUSH = 0.3;
export const THIRD_PARTY = 0.22;
export const EDGE_FIGHT = 0.2;

/* ───────────────────────── Ranks ───────────────────────── */

export interface TierDef {
  id: string;
  min: number;
  color: string;
  icon: string;
  name: { en: string; es: string };
  /** RP you stake to enter a match at this tier. */
  entry: number;
}

export const TIERS: TierDef[] = [
  { id: 'bronze', min: 0, color: '#c08457', icon: '🥉', entry: 0, name: { en: 'Bronze', es: 'Bronce' } },
  { id: 'silver', min: 300, color: '#cbd5e1', icon: '🥈', entry: 0, name: { en: 'Silver', es: 'Plata' } },
  { id: 'gold', min: 700, color: '#fbbf24', icon: '🥇', entry: 5, name: { en: 'Gold', es: 'Oro' } },
  { id: 'platinum', min: 1200, color: '#5eead4', icon: '💠', entry: 8, name: { en: 'Platinum', es: 'Platino' } },
  { id: 'diamond', min: 1800, color: '#93c5fd', icon: '💎', entry: 12, name: { en: 'Diamond', es: 'Diamante' } },
  { id: 'master', min: 2600, color: '#c084fc', icon: '🔮', entry: 16, name: { en: 'Master', es: 'Maestro' } },
  { id: 'polymath', min: 3600, color: '#f472b6', icon: '🕸️', entry: 20, name: { en: 'Polymath', es: 'Polímata' } },
];

/** Placement points for a 100-player lobby; smaller lobbies use the same curve by percentile. */
export function placementPoints(placement: number, players: number): number {
  // Smaller lobbies map onto the 100-player scale: 1st stays 1st, last stays last.
  const p = players <= 1 ? 1 : Math.round(1 + ((placement - 1) / (players - 1)) * 99);
  if (p === 1) return 50;
  if (p === 2) return 38;
  if (p === 3) return 32;
  if (p <= 5) return 25;
  if (p <= 10) return 17;
  if (p <= 15) return 10;
  if (p <= 25) return 5;
  if (p <= 50) return 1;
  return 0;
}

export const KILL_RP = 6;
export const KILL_RP_CAP = 60;
export const FIRST_WIN_RP = 25;

/** Unclear-question swaps per match. */
export const SKIPS_PER_MATCH = 3;

/* ───────────────────────── Season pass ───────────────────────── */

export const PASS_TIER_XP = 200;
export const PASS_TIERS = 30;

export type PassReward =
  | { kind: 'gems'; n: number }
  | { kind: 'chest'; n: number }
  | { kind: 'title'; id: string }
  | { kind: 'frame'; id: string };

/** Season reward track (tier index → reward). Free for everyone, no premium lane. */
export const PASS_REWARDS: PassReward[] = Array.from({ length: PASS_TIERS }, (_, i): PassReward => {
  const tier = i + 1;
  const titles: Record<number, string> = { 4: 'biasHunter', 9: 'signalKeeper', 14: 'noiseWalker', 19: 'baseRateSniper', 24: 'latticeLegend', 30: 'lastMind' };
  const frames: Record<number, string> = { 2: 'steel', 7: 'neon', 12: 'ember', 17: 'aurora', 22: 'void', 27: 'gold' };
  if (titles[tier]) return { kind: 'title', id: titles[tier] };
  if (frames[tier]) return { kind: 'frame', id: frames[tier] };
  if (tier % 5 === 0) return { kind: 'chest', n: tier >= 20 ? 2 : 1 };
  return { kind: 'gems', n: 10 + Math.floor(tier / 3) * 5 };
});

export const FRAMES: Record<string, { ring: string; glow: string }> = {
  none: { ring: '#334155', glow: 'transparent' },
  steel: { ring: '#94a3b8', glow: '#94a3b855' },
  neon: { ring: '#22d3ee', glow: '#22d3ee88' },
  ember: { ring: '#f97316', glow: '#f9731688' },
  aurora: { ring: '#a78bfa', glow: '#34d39988' },
  void: { ring: '#7c3aed', glow: '#7c3aedaa' },
  gold: { ring: '#fbbf24', glow: '#fbbf24aa' },
};

/** Season names cycle through models; one season per calendar month. */
export const SEASON_MODELS = [
  { en: 'Inversion', es: 'Inversión' },
  { en: 'Second-Order', es: 'Segundo Orden' },
  { en: 'Margin of Safety', es: 'Margen de Seguridad' },
  { en: 'Bayes', es: 'Bayes' },
  { en: 'Feedback', es: 'Retroalimentación' },
  { en: 'Compounding', es: 'Interés Compuesto' },
  { en: 'Red Queen', es: 'Reina Roja' },
  { en: 'Fat Tails', es: 'Colas Gruesas' },
  { en: 'Leverage', es: 'Palancas' },
  { en: 'Emergence', es: 'Emergencia' },
  { en: 'First Principles', es: 'Primeros Principios' },
  { en: 'Antifragile', es: 'Antifrágil' },
];

/** Region of a course from its tags (first tag that maps; plaza as a fallback). */
export function regionOfTags(tags: readonly string[]): RegionId {
  for (const t of tags) if (TAG_REGION[t]) return TAG_REGION[t];
  return 'plaza';
}
