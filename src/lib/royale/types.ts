/**
 * Last Mind Standing — shared types.
 *
 * A battle royale where the weapons are mental models and every shot is a
 * question from the courses. The match is a pure state machine (`match.ts`)
 * driven by an internal clock, so it is deterministic under test and pauses
 * cleanly while the player reads.
 */

export type RegionId = 'plaza' | 'delta' | 'peaks' | 'bayou' | 'docks' | 'ridge' | 'works' | 'wilds';
export type Rarity = 'common' | 'rare' | 'epic' | 'legendary';
export type ModeId = 'royale' | 'rapid';

/* ───────────────────────── Content ───────────────────────── */

/** One fight-ready question. `t` topic index, `l` lesson index inside the topic. */
export interface BankQ {
  t: number;
  l: number;
  q: string;
  o: string[];
  /** Index of the correct option. */
  c: number;
  e?: string;
  /** 0 lesson check, 1 pretest, 2 final exam. */
  k: 0 | 1 | 2;
}

export interface Bank {
  v: 1;
  topics: { s: string; L: string[] }[];
  qs: BankQ[];
}

/** A mental model as the game sees it (built at page render). */
export interface TopicMeta {
  slug: string;
  title: string;
  /** Title before the colon: "Inversion: Think Backwards" → "Inversion". */
  short: string;
  tagline: string;
  description: string;
  icon: string;
  /** 0 beginner … 3 expert: sets the weapon class. */
  level: 0 | 1 | 2 | 3;
  region: RegionId;
  href: string;
  lessons: { slug: string; title: string; href: string }[];
}

/* ───────────────────────── Match ───────────────────────── */

export interface Weapon {
  topic: string;
  rarity: Rarity;
}

export interface Gear {
  vest: 0 | 1 | 2 | 3;
  helmet: 0 | 1 | 2 | 3;
}

export interface Items {
  bandage: number;
  medkit: number;
  focus: number;
}

export type ItemKind = keyof Items;

export interface Bot {
  id: number;
  name: string;
  alive: boolean;
  region: RegionId;
  weapon: string;
  rarity: Rarity;
  /** 0.85 … 1.15 damage multiplier. */
  skill: number;
  kills: number;
}

export type FightTag = 'hunt' | 'ambush' | 'airdrop' | 'third' | 'edge' | 'final' | 'champion' | 'revenge' | 'landing';

export interface Enemy {
  bot: number;
  hp: number;
  armor: 0 | 1 | 2 | 3;
  /** Damage this enemy deals per hit before your armour. */
  dmg: number;
  tag: FightTag;
  distance: number;
}

export interface ExchangeResult {
  picked: number | null;
  correct: boolean;
  head: boolean;
  /** Damage you dealt (after the enemy's armour). */
  dealt: number;
  /** Damage you took (after yours). */
  taken: number;
  killed: boolean;
}

export interface Exchange {
  /** Index into bank.qs. */
  qi: number;
  /** Shuffled display order of option indices. */
  order: number[];
  startT: number;
  /** Shot clock in ms. */
  clock: number;
  /** attack: your weapon's model; defend: the enemy's model; revive: second wind. */
  mode: 'attack' | 'defend' | 'revive';
  /** Headshot window as a share of the clock. */
  window: number;
  result?: ExchangeResult;
}

export type LootKind = 'weapon' | 'vest' | 'helmet' | ItemKind;

export interface LootItem {
  kind: LootKind;
  level?: number;
  count?: number;
  weapon?: Weapon;
  /** Set once the item is in your pack (armour/heals auto-pick). */
  taken?: boolean;
  /** Weapon cards are optional: the player may leave them. */
  left?: boolean;
}

export type Move =
  | { kind: 'hunt'; bot: number; distance: number }
  | { kind: 'search'; place: number; ambush: boolean }
  | { kind: 'airdrop' }
  | { kind: 'rotate' }
  | { kind: 'wait' };

export type Stage =
  | { k: 'land' }
  | { k: 'loot'; items: LootItem[]; source: 'landing' | 'crate' | 'deathbox' | 'airdrop'; place?: number }
  | { k: 'choose'; moves: Move[] }
  | { k: 'fight'; enemy: Enemy; ex: Exchange; after?: LootItem[]; place?: number }
  | { k: 'knocked'; enemy: Enemy | null; ex: Exchange; after?: LootItem[] }
  | { k: 'over'; won: boolean };

export interface FeedLine {
  id: number;
  t: number;
  killer: string | null;
  victim: string;
  weapon: string | null;
  /** 'you' when the player is involved. */
  you?: 'killer' | 'victim';
  noise?: boolean;
  head?: boolean;
}

export interface Zone {
  x: number;
  y: number;
  r: number;
}

export interface LogEntry {
  qi: number;
  correct: boolean;
  picked: number | null;
  ms: number;
  mode: Exchange['mode'];
  phase: number;
}

export interface MatchState {
  v: 1;
  mode: ModeId;
  /** Active clock (ms): runs while you choose or fight, pauses while you read. */
  t: number;
  phase: number;
  phaseT: number;
  phaseStartAlive: number;
  rotated: boolean;
  finalPending: boolean;
  final: boolean;
  zones: Zone[];
  pos: { x: number; y: number };
  landing: RegionId;
  region: RegionId;
  heat: Record<RegionId, number>;
  hp: number;
  gear: Gear;
  items: Items;
  weapons: [Weapon | null, Weapon | null];
  active: 0 | 1;
  focus: number;
  secondWind: boolean;
  bots: Bot[];
  alive: number;
  kills: number;
  damage: number;
  headshots: number;
  feed: FeedLine[];
  feedSeq: number;
  stage: Stage;
  log: LogEntry[];
  used: Record<number, 1>;
  /** "Unclear question" swaps left this match. */
  skips: number;
  airdrop: { phase: number; taken: boolean } | null;
  killer: { bot: number; qi: number | null; noise: boolean } | null;
  placement: number | null;
  discovered: string[];
  /** Difficulty knob from rank and recent form (enemy damage multiplier). */
  pressure: number;
  revenge: { name: string; qkey: string | null; used: boolean } | null;
  callsign: string;
  /** Per-weapon shots, hits and kills this match (merged into the arsenal). */
  wstats: Record<string, { shots: number; hits: number; kills: number }>;
}

/** Side effects for the UI (sound, shake, banners). */
export type Fx =
  | { type: 'hit'; dmg: number; head: boolean }
  | { type: 'hurt'; dmg: number; crit: boolean }
  | { type: 'kill'; name: string; head: boolean }
  | { type: 'loot'; rarity: Rarity | null }
  | { type: 'phase'; phase: number }
  | { type: 'noise'; dmg: number }
  | { type: 'airdrop' }
  | { type: 'knocked' }
  | { type: 'revived' }
  | { type: 'dead' }
  | { type: 'win' }
  | { type: 'heal'; amount: number }
  | { type: 'equip'; what: LootKind; level?: number }
  | { type: 'third' }
  | { type: 'final' }
  | { type: 'discover'; topic: string }
  | { type: 'timeout' }
  | { type: 'land' };

export type Action =
  | { a: 'land'; region: RegionId }
  | { a: 'take'; i: number; slot?: 0 | 1 }
  | { a: 'leave'; i: number }
  | { a: 'lootDone' }
  | { a: 'move'; i: number }
  | { a: 'answer'; pick: number }
  | { a: 'next' }
  | { a: 'use'; item: ItemKind }
  | { a: 'swap' }
  | { a: 'tick'; dt: number }
  /** Leave the match: counts as an elimination at the current placement. */
  | { a: 'forfeit' }
  /** Swap an unclear question for another one (limited per match). */
  | { a: 'skip' };

/* ───────────────────────── Profile ───────────────────────── */

export interface MatchSummary {
  at: number;
  mode: ModeId;
  placement: number;
  players: number;
  kills: number;
  won: boolean;
  region: RegionId;
  rp: number;
  accuracy: number;
  seconds: number;
}

export interface Profile {
  v: 1;
  callsign: string;
  rp: number;
  peakRp: number;
  stats: {
    matches: number;
    wins: number;
    top10: number;
    kills: number;
    damage: number;
    headshots: number;
    answers: number;
    correct: number;
    bestPlacement: number;
    seconds: number;
  };
  winStreak: number;
  lossStreak: number;
  /** Local day of the last win (first-win-of-the-day bonus). */
  lastWinDay: string | null;
  arsenal: Record<string, { kills: number; shots: number; hits: number }>;
  discovered: Record<string, 1>;
  regions: Partial<Record<RegionId, number>>;
  /** Who eliminated you last, and with which question (stable key). */
  nemesis: { name: string; qkey: string | null } | null;
  history: MatchSummary[];
  pass: { season: string; claimed: number[] };
  cosmetics: { owned: string[]; title: string; frame: string };
  mode: ModeId;
}
