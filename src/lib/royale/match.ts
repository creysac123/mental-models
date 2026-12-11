/**
 * Last Mind Standing — the match as a pure state machine.
 *
 *   createMatch → land(region) → loot → choose ⇄ (fight | loot) … → final → over
 *
 * `step(state, action, ctx)` never mutates its input and returns the next
 * state plus UI effects. Time only moves through `tick(dt)`, and only while
 * the player is choosing or a shot clock is running: reading loot cards or an
 * explanation pauses the Noise, so learning is never punished.
 */
import {
  clockFor,
  CRATE_ITEMS,
  EDGE_FIGHT,
  ENEMY_ARMOR_REDUCTION,
  ENEMY_HP,
  EXAM_GOLD_DMG,
  FIST_DMG,
  FOCUS_CLOCK_MS,
  FOCUS_DMG,
  FOCUS_EXCHANGES,
  HEADSHOT_MULT,
  HEADSHOT_WINDOW,
  HEAL,
  HELMET_REDUCTION,
  LANDING_FIGHT,
  MASTERY_DMG_MAX,
  MAX_HP,
  MODES,
  onIsland,
  RARITY_MULT,
  RARITY_ODDS,
  RARITY_ORDER,
  REGION_BY_ID,
  regionAt,
  REGIONS,
  SEARCH_AMBUSH,
  SECOND_WIND_HP,
  SKIPS_PER_MATCH,
  THIRD_PARTY,
  TIMEOUT_MULT,
  type PhaseDef,
  VEST_REDUCTION,
  WEAPON_CLASS,
} from '@/lib/royale/config';
import { botNames, lcg } from '@/lib/royale/names';
import { wordCount, type QuestionBank } from '@/lib/royale/bank';
import type {
  Action,
  Bot,
  Enemy,
  Exchange,
  FeedLine,
  FightTag,
  Fx,
  ItemKind,
  LootItem,
  MatchState,
  ModeId,
  Move,
  Rarity,
  RegionId,
  TopicMeta,
  Weapon,
  Zone,
} from '@/lib/royale/types';

export interface Mastery {
  lessons: number;
  total: number;
  exam: boolean;
}

export interface MatchCtx {
  bank: QuestionBank;
  topics: Record<string, TopicMeta>;
  regionTopics: Record<RegionId, string[]>;
  mastery: (slug: string) => Mastery;
  rand: () => number;
  /** Question keys from recent matches: asked only when nothing fresher is left. */
  recent?: Set<string>;
}

export interface NewMatchOpts {
  mode: ModeId;
  callsign: string;
  lang: string;
  /** Enemy damage multiplier (rank + recent form). */
  pressure: number;
  nemesis: { name: string; qkey: string | null } | null;
  seed: number;
}

interface Env {
  s: MatchState;
  ctx: MatchCtx;
  fx: Fx[];
}

/* ───────────────────────── Helpers ───────────────────────── */

const pick = <T>(arr: T[], r: () => number): T => arr[Math.floor(r() * arr.length)];

function shuffle<T>(arr: T[], r: () => number): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function phaseDef(s: MatchState): PhaseDef {
  const phases = MODES[s.mode].phases;
  return phases[Math.min(s.phase, phases.length - 1)];
}

export function aliveBots(s: MatchState): Bot[] {
  return s.bots.filter((b) => b.alive);
}

function playerAlive(s: MatchState): boolean {
  return !(s.stage.k === 'over' && !s.stage.won);
}

export function aliveCount(s: MatchState): number {
  return aliveBots(s).length + (playerAlive(s) ? 1 : 0);
}

export function heatClass(s: MatchState, region: RegionId): 'hot' | 'warm' | 'quiet' {
  const share = (s.heat[region] ?? 0) / Math.max(1, s.bots.length);
  if (share >= 0.16) return 'hot';
  if (share <= 0.08) return 'quiet';
  return 'warm';
}

function rollRarity(r: () => number, boost: number): Rarity {
  const b = Math.max(-0.2, Math.min(0.3, boost));
  const odds = RARITY_ODDS.map(([k, p]) => {
    if (k === 'common') return [k, Math.max(0.05, p - b)] as const;
    if (k === 'rare') return [k, p + b * 0.5] as const;
    if (k === 'epic') return [k, p + b * 0.35] as const;
    return [k, p + b * 0.15] as const;
  });
  const total = odds.reduce((a, [, p]) => a + p, 0);
  let roll = r() * total;
  for (const [k, p] of odds) {
    roll -= p;
    if (roll < 0) return k;
  }
  return 'common';
}

function rollLevel(r: () => number, phase: number, boost = 0): 1 | 2 | 3 {
  const table: [number, number][] = [
    [0.72, 0.95],
    [0.5, 0.88],
    [0.3, 0.78],
    [0.2, 0.68],
    [0.15, 0.6],
  ];
  const [a, b] = table[Math.min(phase, table.length - 1)];
  const roll = r() - boost;
  return roll < a ? 1 : roll < b ? 2 : 3;
}

function rollArmor(r: () => number, odds: [number, number, number]): 0 | 1 | 2 | 3 {
  const roll = r();
  if (roll < odds[2]) return 3;
  if (roll < odds[2] + odds[1]) return 2;
  if (roll < odds[2] + odds[1] + odds[0]) return 1;
  return 0;
}

function pickTopic(ctx: MatchCtx, region: RegionId): string {
  const list = ctx.regionTopics[region]?.length ? ctx.regionTopics[region] : Object.keys(ctx.topics);
  return pick(list, ctx.rand);
}

function randomIn(z: Zone, spread: number, r: () => number): { x: number; y: number } {
  for (let i = 0; i < 12; i++) {
    const a = r() * Math.PI * 2;
    const d = Math.sqrt(r()) * z.r * spread;
    const x = z.x + Math.cos(a) * d;
    const y = z.y + Math.sin(a) * d;
    if (onIsland(x, y)) return { x, y };
  }
  return { x: z.x, y: z.y };
}

function makeZones(mode: ModeId, r: () => number): Zone[] {
  const phases = MODES[mode].phases;
  const zones: Zone[] = [{ x: 500 + (r() - 0.5) * 160, y: 500 + (r() - 0.5) * 160, r: phases[0].r }];
  const radii = [...phases.slice(1).map((p) => p.r), 28];
  for (const nr of radii) {
    const prev = zones[zones.length - 1];
    let placed: Zone | null = null;
    for (let tries = 0; tries < 24 && !placed; tries++) {
      const a = r() * Math.PI * 2;
      const d = r() * (prev.r - nr) * 0.85;
      const x = prev.x + Math.cos(a) * d;
      const y = prev.y + Math.sin(a) * d;
      if (onIsland(x, y)) placed = { x, y, r: nr };
    }
    zones.push(placed ?? { x: prev.x, y: prev.y, r: nr });
  }
  return zones;
}

/** What a weapon does for you right now, including what studying its course added. */
export function weaponPower(
  ctx: Pick<MatchCtx, 'topics' | 'mastery'>,
  w: Weapon | null,
): { dmg: number; clockS: number; window: number; gold: boolean; scope: boolean; mag: boolean; mastery: number } {
  if (!w) return { dmg: FIST_DMG, clockS: 0, window: HEADSHOT_WINDOW, gold: false, scope: false, mag: false, mastery: 0 };
  const meta = ctx.topics[w.topic];
  const cls = WEAPON_CLASS[meta?.level ?? 0];
  const m = ctx.mastery(w.topic);
  // Every lesson counts: the bonus grows with the share of the course you've finished.
  const mastery = m.total > 0 ? Math.round(MASTERY_DMG_MAX * Math.min(1, m.lessons / m.total)) : 0;
  const scope = m.total > 0 && m.lessons >= Math.ceil(m.total / 3);
  const mag = m.total > 0 && m.lessons >= Math.ceil((2 * m.total) / 3);
  const dmg = Math.round((cls.dmg + mastery + (mag ? 8 : 0) + (m.exam ? EXAM_GOLD_DMG : 0)) * RARITY_MULT[w.rarity]);
  return {
    dmg,
    clockS: cls.clock + (scope ? 2 : 0),
    window: HEADSHOT_WINDOW + (m.exam ? 0.1 : 0),
    gold: m.exam,
    scope,
    mag,
    mastery,
  };
}

function pushFeed(s: MatchState, line: Omit<FeedLine, 'id' | 't'>) {
  s.feedSeq += 1;
  s.feed.push({ ...line, id: s.feedSeq, t: s.t });
  if (s.feed.length > 6) s.feed.splice(0, s.feed.length - 6);
}

function wstat(s: MatchState, topic: string) {
  s.wstats[topic] ??= { shots: 0, hits: 0, kills: 0 };
  return s.wstats[topic];
}

function discover(env: Env, topic: string) {
  if (!env.s.discovered.includes(topic)) {
    env.s.discovered.push(topic);
    env.fx.push({ type: 'discover', topic });
  }
}

/* ───────────────────────── Setup ───────────────────────── */

export function createMatch(opts: NewMatchOpts, ctx: MatchCtx): MatchState {
  const m = MODES[opts.mode];
  const r = ctx.rand;
  const names = botNames(m.players - 1, lcg(opts.seed), opts.lang, opts.callsign);
  if (opts.nemesis && opts.nemesis.name !== opts.callsign && !names.includes(opts.nemesis.name)) names[0] = opts.nemesis.name;

  // Two hot drops, three warm, three quiet: the map tells you where the fights are.
  const order = shuffle(
    REGIONS.map((x) => x.id),
    r,
  );
  const weight = Object.fromEntries(order.map((id, i) => [id, i < 2 ? 2.6 : i < 5 ? 1.1 : 0.45])) as Record<RegionId, number>;
  const total = order.reduce((a, id) => a + weight[id], 0);
  const heat = Object.fromEntries(order.map((id) => [id, 0])) as Record<RegionId, number>;

  const bots: Bot[] = names.map((name, id) => {
    let roll = r() * total;
    let region: RegionId = order[0];
    for (const rid of order) {
      roll -= weight[rid];
      if (roll < 0) {
        region = rid;
        break;
      }
    }
    heat[region] += 1;
    return {
      id,
      name,
      alive: true,
      region,
      weapon: pickTopic(ctx, region),
      rarity: rollRarity(r, -0.05),
      skill: 0.85 + r() * 0.3,
      kills: 0,
    };
  });

  return {
    v: 1,
    mode: opts.mode,
    t: 0,
    phase: 0,
    phaseT: 0,
    phaseStartAlive: m.players,
    rotated: false,
    finalPending: false,
    final: false,
    zones: makeZones(opts.mode, r),
    pos: { x: 500, y: 500 },
    landing: 'plaza',
    region: 'plaza',
    heat,
    hp: MAX_HP,
    gear: { vest: 0, helmet: 0 },
    items: { bandage: 0, medkit: 0, focus: 0 },
    weapons: [null, null],
    active: 0,
    focus: 0,
    secondWind: true,
    bots,
    alive: m.players,
    kills: 0,
    damage: 0,
    headshots: 0,
    feed: [],
    feedSeq: 0,
    stage: { k: 'land' },
    log: [],
    used: {},
    skips: SKIPS_PER_MATCH,
    airdrop: null,
    killer: null,
    placement: null,
    discovered: [],
    pressure: opts.pressure,
    revenge: opts.nemesis ? { name: opts.nemesis.name, qkey: opts.nemesis.qkey, used: false } : null,
    callsign: opts.callsign,
    wstats: {},
  };
}

/* ───────────────────────── Questions ───────────────────────── */

export function pickQuestion(s: MatchState, ctx: MatchCtx, topic: string): number {
  const { bank, rand: r } = ctx;
  if (bank.qs.length === 0) return -1;
  const fresh = (list: number[]) => list.filter((i) => !s.used[i]);
  let pool = fresh(bank.byTopic.get(topic) ?? []);
  if (!pool.length) {
    for (const t of shuffle(ctx.regionTopics[s.region] ?? [], r)) {
      pool = fresh(bank.byTopic.get(t) ?? []);
      if (pool.length) break;
    }
  }
  if (!pool.length) pool = fresh(bank.qs.map((_, i) => i));
  if (!pool.length) pool = bank.qs.map((_, i) => i);
  if (ctx.recent?.size) {
    const unseen = pool.filter((i) => !ctx.recent!.has(bank.qs[i].key));
    if (unseen.length >= 3) pool = unseen;
  }
  const examP = s.final ? 0.65 : phaseDef(s).exam;
  const wantExam = r() < examP;
  const byKind = pool.filter((i) => (bank.qs[i].k === 2) === wantExam);
  if (byKind.length) pool = byKind;
  // Early on, favour the shorter questions: the ramp is in reading load too.
  if (!s.final && s.phase <= 1 && pool.length > 4) {
    const len = (i: number) => bank.qs[i].q.length + bank.qs[i].o.join('').length;
    pool = pool
      .slice()
      .sort((a, b) => len(a) - len(b))
      .slice(0, Math.ceil(pool.length * 0.6));
  }
  return pool[Math.floor(r() * pool.length)];
}

function newExchange(env: Env, mode: Exchange['mode'], enemy: Enemy | null, firstShot = false): Exchange {
  const { s, ctx } = env;
  const w = s.weapons[s.active];
  const topic =
    mode === 'attack' ? (w?.topic ?? pickTopic(ctx, s.region)) : enemy ? s.bots[enemy.bot].weapon : pickTopic(ctx, s.region);
  let qi = -1;
  if (enemy && s.revenge && !s.revenge.used && s.bots[enemy.bot].name === s.revenge.name) {
    s.revenge.used = true;
    const k = s.revenge.qkey ? ctx.bank.byKey.get(s.revenge.qkey) : undefined;
    if (k !== undefined && !s.used[k]) qi = k;
  }
  if (qi < 0) qi = pickQuestion(s, ctx, topic);
  s.used[qi] = 1;
  const q = ctx.bank.qs[qi];
  const n = q ? q.o.length : 4;
  const order = shuffle(
    Array.from({ length: n }, (_, i) => i),
    ctx.rand,
  );
  const power = weaponPower(ctx, w);
  const bonusS = (mode === 'attack' ? power.clockS : 0) + (s.focus > 0 ? FOCUS_CLOCK_MS / 1000 : 0);
  const phase = s.final ? MODES[s.mode].phases.length : s.phase;
  const clock = clockFor(q ? wordCount(q) : 30, bonusS, phase);
  const window = mode === 'attack' ? power.window + (firstShot ? 0.15 : 0) : HEADSHOT_WINDOW;
  return { qi, order, startT: s.t, clock, mode, window };
}

/* ───────────────────────── Loot ───────────────────────── */

function weaponItem(env: Env, region: RegionId, boost: number, rarity?: Rarity): LootItem {
  return {
    kind: 'weapon',
    weapon: { topic: pickTopic(env.ctx, region), rarity: rarity ?? rollRarity(env.ctx.rand, boost + env.s.phase * 0.04) },
  };
}

function rollItem(env: Env, region: RegionId, boost: number): LootItem {
  const r = env.ctx.rand;
  let roll = r();
  let kind = 'bandage';
  for (const [k, p] of CRATE_ITEMS) {
    roll -= p;
    if (roll < 0) {
      kind = k;
      break;
    }
  }
  switch (kind) {
    case 'weapon':
      return weaponItem(env, region, boost);
    case 'vest':
    case 'helmet':
      return { kind, level: rollLevel(r, env.s.phase, boost) };
    case 'bandage':
      return { kind: 'bandage', count: r() < 0.5 ? 3 : 2 };
    default:
      return { kind: kind as 'medkit' | 'focus', count: 1 };
  }
}

function crate(env: Env, region: RegionId, boost: number): LootItem[] {
  const n = 2 + (env.ctx.rand() < 0.35 ? 1 : 0);
  return Array.from({ length: n }, () => rollItem(env, region, boost));
}

function deathbox(env: Env, enemy: Enemy): LootItem[] {
  const b = env.s.bots[enemy.bot];
  const items: LootItem[] = [{ kind: 'weapon', weapon: { topic: b.weapon, rarity: b.rarity } }];
  const roll = env.ctx.rand();
  if (roll < 0.45) items.push({ kind: 'bandage', count: 2 });
  else if (roll < 0.63) items.push({ kind: 'vest', level: Math.max(1, enemy.armor) });
  else if (roll < 0.78) items.push({ kind: 'helmet', level: Math.max(1, enemy.armor) });
  else if (roll < 0.92) items.push({ kind: 'focus', count: 1 });
  else items.push({ kind: 'medkit', count: 1 });
  return items;
}

function airdropLoot(env: Env): LootItem[] {
  const region = pick(REGIONS, env.ctx.rand).id;
  return [
    weaponItem(env, region, 0, 'legendary'),
    { kind: env.ctx.rand() < 0.5 ? 'vest' : 'helmet', level: 3 },
    { kind: 'medkit', count: 1 },
  ];
}

const CAP: Record<ItemKind, number> = { bandage: 8, medkit: 3, focus: 3 };

function autoPick(env: Env, it: LootItem) {
  const { s, fx } = env;
  switch (it.kind) {
    case 'vest':
    case 'helmet': {
      const level = (it.level ?? 1) as 1 | 2 | 3;
      if (level > s.gear[it.kind]) {
        s.gear[it.kind] = level;
        it.taken = true;
        fx.push({ type: 'equip', what: it.kind, level });
      } else it.left = true;
      break;
    }
    case 'bandage':
    case 'medkit':
    case 'focus': {
      const before = s.items[it.kind];
      s.items[it.kind] = Math.min(CAP[it.kind], before + (it.count ?? 1));
      if (s.items[it.kind] > before) it.taken = true;
      else it.left = true;
      break;
    }
    case 'weapon': {
      const w = it.weapon!;
      const same = s.weapons.findIndex((x) => x?.topic === w.topic);
      if (same >= 0) {
        if (RARITY_ORDER.indexOf(w.rarity) > RARITY_ORDER.indexOf(s.weapons[same]!.rarity)) {
          s.weapons[same] = w;
          it.taken = true;
          fx.push({ type: 'equip', what: 'weapon' });
        } else it.left = true;
        break;
      }
      const empty = s.weapons.findIndex((x) => !x);
      if (empty >= 0) {
        s.weapons[empty] = w;
        if (!s.weapons[s.active]) s.active = empty as 0 | 1;
        it.taken = true;
        discover(env, w.topic);
        fx.push({ type: 'equip', what: 'weapon' });
      }
      break;
    }
  }
}

function openLoot(env: Env, items: LootItem[], source: 'landing' | 'crate' | 'deathbox' | 'airdrop', place?: number) {
  // Weapons first so an empty slot takes the first model found.
  for (const it of items) autoPick(env, it);
  env.s.stage = { k: 'loot', items, source, place };
  let best: Rarity | null = null;
  for (const it of items)
    if (it.weapon && (!best || RARITY_ORDER.indexOf(it.weapon.rarity) > RARITY_ORDER.indexOf(best))) best = it.weapon.rarity;
  env.fx.push({ type: 'loot', rarity: best });
}

/* ───────────────────────── Fights ───────────────────────── */

/** An opponent near you. Your nemesis is only ever offered as a hunt you choose. */
function pickBotNear(env: Env, forHunt = false): number | null {
  const { s, ctx } = env;
  let alive = aliveBots(s);
  if (!alive.length) return null;
  if (s.revenge && !s.revenge.used) {
    const n = alive.find((b) => b.name === s.revenge!.name);
    if (n && forHunt) return n.id;
    if (n && alive.length > 1) alive = alive.filter((b) => b.id !== n.id);
  }
  const near = s.phase === 0 ? alive.filter((b) => b.region === s.region) : alive;
  return pick(near.length ? near : alive, ctx.rand).id;
}

function startFight(env: Env, tag: FightTag, botId: number, first: 'attack' | 'defend', after?: LootItem[], place?: number) {
  const { s, ctx } = env;
  const b = s.bots[botId];
  const m = MODES[s.mode];
  const ph = phaseDef(s);
  let armor = rollArmor(ctx.rand, ph.armor);
  if (tag === 'champion') armor = 3;
  else if (tag === 'final' || tag === 'airdrop') armor = Math.max(armor, 2) as 2 | 3;
  const base = s.final ? m.finalDmg : ph.dmg;
  const dmg = Math.round(base * b.skill * Math.sqrt(RARITY_MULT[b.rarity]) * (tag === 'champion' ? 1.1 : 1));
  const enemy: Enemy = { bot: botId, hp: ENEMY_HP, armor, dmg, tag, distance: Math.round(40 + ctx.rand() * 220) };
  s.stage = { k: 'fight', enemy, ex: newExchange(env, first, enemy, first === 'attack'), after, place };
}

function killBot(env: Env, enemy: Enemy, head: boolean) {
  const { s, fx } = env;
  const b = s.bots[enemy.bot];
  b.alive = false;
  s.kills += 1;
  const w = s.weapons[s.active];
  wstat(s, w?.topic ?? '_fists').kills += 1;
  pushFeed(s, { killer: s.callsign, victim: b.name, weapon: w?.topic ?? null, you: 'killer', head });
  fx.push({ type: 'kill', name: b.name, head });
}

function eliminateBot(env: Env, victim: Bot, byNoise: boolean) {
  const { s, ctx } = env;
  victim.alive = false;
  if (byNoise) {
    pushFeed(s, { killer: null, victim: victim.name, weapon: null, noise: true });
    return;
  }
  const others = aliveBots(s).filter((b) => b.id !== victim.id);
  if (!others.length) {
    pushFeed(s, { killer: null, victim: victim.name, weapon: null, noise: true });
    return;
  }
  const sameRegion = others.filter((b) => b.region === victim.region);
  const killer = pick(sameRegion.length ? sameRegion : others, ctx.rand);
  killer.kills += 1;
  // Winners loot winners' gear: veterans carry better models.
  if (ctx.rand() < 0.35) {
    const i = RARITY_ORDER.indexOf(killer.rarity);
    killer.rarity = RARITY_ORDER[Math.min(3, i + 1)];
  }
  pushFeed(s, { killer: killer.name, victim: victim.name, weapon: killer.weapon, head: ctx.rand() < 0.3 });
}

/** Remove bots until `target` players remain (never below the finalists, never your opponent). */
function cull(env: Env, target: number, maxNow: number, noise: boolean) {
  const { s, ctx } = env;
  const keep = MODES[s.mode].finalists;
  const st = s.stage;
  const busy = st.k === 'fight' ? st.enemy.bot : st.k === 'knocked' && st.enemy ? st.enemy.bot : -1;
  let done = 0;
  while (done < maxNow) {
    const alive = aliveBots(s);
    if (alive.length + 1 <= Math.max(target, keep + 1) || alive.length <= keep) break;
    const pool = alive.filter((b) => b.id !== busy && !(s.revenge && !s.revenge.used && b.name === s.revenge.name));
    if (!pool.length) break;
    eliminateBot(env, pick(pool, ctx.rand), noise && ctx.rand() < 0.5);
    done += 1;
  }
}

function die(env: Env, killerBot: number | null, qi: number | null, noise: boolean) {
  const { s, fx } = env;
  s.placement = aliveBots(s).length + 1;
  s.killer = { bot: killerBot ?? -1, qi, noise };
  if (killerBot !== null) {
    const k = s.bots[killerBot];
    k.kills += 1;
    pushFeed(s, { killer: k.name, victim: s.callsign, weapon: k.weapon, you: 'victim' });
  } else pushFeed(s, { killer: null, victim: s.callsign, weapon: null, you: 'victim', noise: true });
  s.hp = 0;
  s.stage = { k: 'over', won: false };
  fx.push({ type: 'dead' });
}

function win(env: Env) {
  env.s.placement = 1;
  env.s.stage = { k: 'over', won: true };
  env.fx.push({ type: 'win' });
}

function knockOrDie(env: Env, enemy: Enemy | null, qi: number | null, after?: LootItem[]) {
  const { s, fx } = env;
  s.hp = 0;
  if (s.secondWind) {
    s.secondWind = false;
    fx.push({ type: 'knocked' });
    s.stage = { k: 'knocked', enemy, ex: newExchange(env, 'revive', enemy), after };
    return;
  }
  die(env, enemy ? enemy.bot : null, qi, !enemy);
}

function resolve(env: Env, picked: number | null) {
  const { s, ctx, fx } = env;
  const st = s.stage;
  if (st.k !== 'fight' && st.k !== 'knocked') return;
  const ex = st.ex;
  if (ex.result) return;
  const q = ctx.bank.qs[ex.qi];
  const ms = s.t - ex.startT;
  const correct = picked !== null && q !== undefined && picked === q.c;
  s.log.push({ qi: ex.qi, correct, picked, ms, mode: ex.mode, phase: s.final ? MODES[s.mode].phases.length : s.phase });
  if (picked === null) fx.push({ type: 'timeout' });

  if (st.k === 'knocked') {
    ex.result = { picked, correct, head: false, dealt: 0, taken: 0, killed: false };
    if (correct) {
      s.hp = SECOND_WIND_HP;
      fx.push({ type: 'revived' });
    } else die(env, st.enemy ? st.enemy.bot : null, ex.qi, !st.enemy);
    return;
  }

  const enemy = st.enemy;
  const w = s.weapons[s.active];
  const ws = ex.mode === 'attack' ? wstat(s, w?.topic ?? '_fists') : null;
  if (ws) ws.shots += 1;
  let dealt = 0;
  let taken = 0;
  let head = false;
  let killed = false;
  if (correct) {
    head = ms <= ex.clock * ex.window;
    const p = weaponPower(ctx, w);
    dealt = Math.round(
      p.dmg * (head ? HEADSHOT_MULT : 1) * (s.focus > 0 ? FOCUS_DMG : 1) * (1 - ENEMY_ARMOR_REDUCTION[enemy.armor]),
    );
    enemy.hp = Math.max(0, enemy.hp - dealt);
    s.damage += dealt;
    if (head) s.headshots += 1;
    if (ws) ws.hits += 1;
    fx.push({ type: 'hit', dmg: dealt, head });
    if (enemy.hp <= 0) {
      killed = true;
      killBot(env, enemy, head);
    }
  } else {
    let d = enemy.dmg * s.pressure;
    if (picked === null) d *= TIMEOUT_MULT * (1 - HELMET_REDUCTION[s.gear.helmet]);
    d *= 1 - VEST_REDUCTION[s.gear.vest];
    taken = Math.max(1, Math.round(d));
    s.hp -= taken;
    fx.push({ type: 'hurt', dmg: taken, crit: picked === null });
  }
  if (s.final && !killed) {
    const tickDmg = MODES[s.mode].finalTick;
    s.hp -= tickDmg;
    taken += tickDmg;
  }
  if (s.focus > 0) s.focus -= 1;
  s.hp = Math.max(0, s.hp);
  ex.result = { picked, correct, head, dealt, taken, killed };
}

/* ───────────────────────── Flow ───────────────────────── */

function genMoves(env: Env): Move[] {
  const { s, ctx } = env;
  const moves: Move[] = [];
  const target = pickBotNear(env, true);
  if (target !== null) moves.push({ kind: 'hunt', bot: target, distance: Math.round(60 + ctx.rand() * 240) });
  if (s.airdrop && !s.airdrop.taken && s.airdrop.phase === s.phase) moves.push({ kind: 'airdrop' });
  else moves.push({ kind: 'search', place: Math.floor(ctx.rand() * 12), ambush: ctx.rand() < SEARCH_AMBUSH });
  moves.push(s.rotated ? { kind: 'wait' } : { kind: 'rotate' });
  return moves;
}

function startFinal(env: Env) {
  const { s, ctx, fx } = env;
  s.final = true;
  s.finalPending = false;
  fx.push({ type: 'final' });
  const fin = MODES[s.mode].finalists;
  let alive = aliveBots(s);
  while (alive.length > fin) {
    eliminateBot(env, pick(alive, ctx.rand), false);
    alive = aliveBots(s);
  }
  const z = s.zones[s.zones.length - 1];
  s.pos = { x: z.x, y: z.y };
  s.region = regionAt(z.x, z.y);
  continueFinal(env);
}

function continueFinal(env: Env) {
  const alive = aliveBots(env.s).sort((a, b) => a.kills - b.kills || a.skill - b.skill);
  if (!alive.length) return win(env);
  startFight(env, alive.length === 1 ? 'champion' : 'final', alive[0].id, 'attack');
}

function toChoose(env: Env) {
  const { s } = env;
  if (s.finalPending) return startFinal(env);
  if (s.final) return continueFinal(env);
  if (aliveBots(s).length === 0) return win(env);
  s.stage = { k: 'choose', moves: genMoves(env) };
}

function endPhase(env: Env) {
  const { s, ctx, fx } = env;
  const m = MODES[s.mode];
  const ph = phaseDef(s);
  if (!s.rotated) {
    s.hp -= ph.noise;
    fx.push({ type: 'noise', dmg: ph.noise });
    const next = s.zones[Math.min(s.phase + 1, s.zones.length - 1)];
    s.pos = randomIn(next, 0.95, ctx.rand);
    s.region = regionAt(s.pos.x, s.pos.y);
  }
  cull(env, ph.endAlive, 999, true);
  const wasLast = s.phase >= m.phases.length - 1;
  s.rotated = false;
  s.phaseT = 0;
  if (wasLast) s.finalPending = true;
  else {
    s.phase += 1;
    s.phaseStartAlive = aliveCount(s);
    fx.push({ type: 'phase', phase: s.phase });
    if (m.airdrops.includes(s.phase)) {
      s.airdrop = { phase: s.phase, taken: false };
      fx.push({ type: 'airdrop' });
    }
  }
  const st = s.stage;
  if (s.hp <= 0) {
    const enemy = st.k === 'fight' ? st.enemy : st.k === 'knocked' ? st.enemy : null;
    knockOrDie(env, enemy, null, st.k === 'fight' ? st.after : undefined);
    return;
  }
  if (st.k === 'choose') toChoose(env);
}

function background(env: Env) {
  const { s } = env;
  const ph = phaseDef(s);
  const progress = Math.min(1, s.phaseT / (ph.dur * 1000));
  const target = Math.round(s.phaseStartAlive + (ph.endAlive - s.phaseStartAlive) * progress);
  cull(env, target, 2, false);
}

/* ───────────────────────── Actions ───────────────────────── */

function land(env: Env, region: RegionId) {
  const { s, ctx, fx } = env;
  if (s.stage.k !== 'land') return;
  const def = REGION_BY_ID[region];
  s.landing = region;
  s.pos = { x: def.x + (ctx.rand() - 0.5) * 60, y: def.y + (ctx.rand() - 0.5) * 60 };
  s.region = regionAt(s.pos.x, s.pos.y);
  fx.push({ type: 'land' });
  const heat = heatClass(s, region);
  const boost = heat === 'hot' ? 0.08 : heat === 'quiet' ? -0.03 : 0;
  const items = [...crate(env, region, boost), ...crate(env, region, boost)];
  if (!items.some((i) => i.kind === 'weapon')) items[0] = weaponItem(env, region, boost);
  // Rookie protection: a first vest if the lobby is going easy on you.
  if (s.pressure < 0.85 && !items.some((i) => i.kind === 'vest')) items.push({ kind: 'vest', level: 1 });
  items.sort((a, b) => (a.kind === 'weapon' ? 0 : 1) - (b.kind === 'weapon' ? 0 : 1));
  openLoot(env, items, 'landing');
}

function take(env: Env, i: number, slot?: 0 | 1) {
  const { s } = env;
  const st = s.stage;
  if (st.k !== 'loot') return;
  const it = st.items[i];
  if (!it || it.taken || it.kind !== 'weapon' || !it.weapon) return;
  const target: 0 | 1 = slot ?? (s.weapons[0] ? (s.weapons[1] ? s.active : 1) : 0);
  s.weapons[target] = it.weapon;
  s.active = target;
  it.taken = true;
  it.left = false;
  discover(env, it.weapon.topic);
  env.fx.push({ type: 'equip', what: 'weapon' });
}

function lootDone(env: Env) {
  const { s, ctx, fx } = env;
  const st = s.stage;
  if (st.k !== 'loot') return;
  if (st.source === 'landing') {
    if (ctx.rand() < LANDING_FIGHT[heatClass(s, s.landing)]) {
      const bot = pickBotNear(env);
      if (bot !== null) return startFight(env, 'landing', bot, 'defend');
    }
    return toChoose(env);
  }
  if ((st.source === 'deathbox' || st.source === 'airdrop') && !s.final && s.phase >= 1 && ctx.rand() < THIRD_PARTY) {
    const bot = pickBotNear(env);
    if (bot !== null) {
      fx.push({ type: 'third' });
      return startFight(env, 'third', bot, 'defend');
    }
  }
  toChoose(env);
}

function move(env: Env, i: number) {
  const { s, ctx } = env;
  const st = s.stage;
  if (st.k !== 'choose') return;
  const mv = st.moves[i];
  if (!mv) return;
  switch (mv.kind) {
    case 'hunt': {
      const b = s.bots[mv.bot];
      if (!b?.alive) return toChoose(env);
      const tag: FightTag = s.revenge && !s.revenge.used && b.name === s.revenge.name ? 'revenge' : 'hunt';
      startFight(env, tag, mv.bot, 'attack');
      if (s.stage.k === 'fight') s.stage.enemy.distance = mv.distance;
      return;
    }
    case 'search': {
      const items = crate(env, s.region, 0);
      if (mv.ambush) {
        const bot = pickBotNear(env);
        if (bot !== null) return startFight(env, 'ambush', bot, 'defend', items, mv.place);
      }
      return openLoot(env, items, 'crate', mv.place);
    }
    case 'airdrop': {
      if (s.airdrop) s.airdrop.taken = true;
      const items = airdropLoot(env);
      const bot = pickBotNear(env);
      if (bot !== null) return startFight(env, 'airdrop', bot, 'attack', items);
      return openLoot(env, items, 'airdrop');
    }
    case 'rotate': {
      s.rotated = true;
      s.pos = randomIn(s.zones[s.phase], 0.6, ctx.rand);
      s.region = regionAt(s.pos.x, s.pos.y);
      if (ctx.rand() < EDGE_FIGHT) {
        const bot = pickBotNear(env);
        if (bot !== null) return startFight(env, 'edge', bot, 'defend');
      }
      return toChoose(env);
    }
    case 'wait': {
      // Hold inside the Signal and let the others fight: skip to the next circle.
      s.phaseT = phaseDef(s).dur * 1000;
      cull(env, phaseDef(s).endAlive, 999, false);
      endPhase(env);
      return;
    }
  }
}

function next(env: Env) {
  const { s } = env;
  const st = s.stage;
  if (st.k === 'fight') {
    if (!st.ex.result) return;
    if (s.hp <= 0) return knockOrDie(env, st.enemy, st.ex.qi, st.after);
    if (st.enemy.hp <= 0) {
      const items = [...deathbox(env, st.enemy), ...(st.after ?? [])];
      return openLoot(env, items, st.enemy.tag === 'airdrop' ? 'airdrop' : 'deathbox', st.place);
    }
    st.ex = newExchange(env, st.ex.mode === 'attack' ? 'defend' : 'attack', st.enemy);
    return;
  }
  if (st.k === 'knocked') {
    if (!st.ex.result?.correct) return;
    if (st.enemy && st.enemy.hp > 0)
      s.stage = { k: 'fight', enemy: st.enemy, ex: newExchange(env, 'attack', st.enemy), after: st.after };
    else toChoose(env);
  }
}

function useItem(env: Env, item: ItemKind) {
  const { s, fx } = env;
  const st = s.stage;
  if (st.k === 'over' || st.k === 'land' || st.k === 'knocked') return;
  if (st.k === 'fight' && !st.ex.result) return;
  if (s.hp <= 0 || s.items[item] <= 0) return;
  const before = s.hp;
  if (item === 'bandage') {
    if (s.hp >= MAX_HP) return;
    s.hp = Math.min(MAX_HP, s.hp + HEAL.bandage);
  } else if (item === 'medkit') {
    if (s.hp >= MAX_HP) return;
    s.hp = MAX_HP;
  } else {
    s.hp = Math.min(MAX_HP, s.hp + HEAL.focus);
    s.focus = FOCUS_EXCHANGES;
  }
  s.items[item] -= 1;
  fx.push({ type: 'heal', amount: s.hp - before });
}

function swap(env: Env) {
  const { s } = env;
  const st = s.stage;
  if ((st.k === 'fight' || st.k === 'knocked') && !st.ex.result) return;
  const other = (1 - s.active) as 0 | 1;
  if (s.weapons[other]) s.active = other;
}

function tick(env: Env, dtRaw: number) {
  const { s } = env;
  const st = s.stage;
  const running = st.k === 'choose' || ((st.k === 'fight' || st.k === 'knocked') && !st.ex.result);
  if (!running) return;
  const dt = Math.max(0, Math.min(500, dtRaw));
  s.t += dt;
  if ((st.k === 'fight' || st.k === 'knocked') && !st.ex.result && s.t >= st.ex.startT + st.ex.clock) resolve(env, null);
  if (!s.final && !s.finalPending && s.stage.k !== 'over') {
    s.phaseT += dt;
    background(env);
    if (s.phaseT >= phaseDef(s).dur * 1000) endPhase(env);
  }
}

export function step(prev: MatchState, action: Action, ctx: MatchCtx): { s: MatchState; fx: Fx[] } {
  if (action.a === 'tick') {
    // Paused (reading loot or an explanation, or the match is over): nothing moves.
    const st = prev.stage;
    const running = st.k === 'choose' || ((st.k === 'fight' || st.k === 'knocked') && !st.ex.result);
    if (!running) return { s: prev, fx: [] };
  }
  const s = structuredClone(prev);
  const env: Env = { s, ctx, fx: [] };
  switch (action.a) {
    case 'land':
      land(env, action.region);
      break;
    case 'take':
      take(env, action.i, action.slot);
      break;
    case 'leave': {
      const st = s.stage;
      if (st.k === 'loot' && st.items[action.i] && !st.items[action.i].taken) st.items[action.i].left = true;
      break;
    }
    case 'lootDone':
      lootDone(env);
      break;
    case 'move':
      move(env, action.i);
      break;
    case 'answer':
      resolve(env, action.pick);
      break;
    case 'next':
      next(env);
      break;
    case 'use':
      useItem(env, action.item);
      break;
    case 'swap':
      swap(env);
      break;
    case 'tick':
      tick(env, action.dt);
      break;
    case 'skip': {
      const st = s.stage;
      if ((st.k === 'fight' || st.k === 'knocked') && !st.ex.result && s.skips > 0) {
        s.skips -= 1;
        st.ex = newExchange(env, st.ex.mode, st.enemy);
      }
      break;
    }
    case 'forfeit':
      if (s.stage.k !== 'over') {
        s.placement = aliveBots(s).length + 1;
        s.killer = { bot: -1, qi: null, noise: false };
        s.hp = 0;
        s.stage = { k: 'over', won: false };
        env.fx.push({ type: 'dead' });
      }
      break;
  }
  s.alive = aliveCount(s);
  return { s, fx: env.fx };
}

/** The Noise boundary right now: shrinks from the last circle to the current one over the phase. */
export function noiseCircle(s: MatchState): Zone {
  const target = s.final ? s.zones[s.zones.length - 1] : s.zones[s.phase];
  const prev = s.final ? s.zones[s.zones.length - 2] : s.phase === 0 ? { x: 500, y: 500, r: 640 } : s.zones[s.phase - 1];
  const p = s.final ? 1 : Math.min(1, s.phaseT / (phaseDef(s).dur * 1000));
  // The wall waits for the first 35% of the phase, then closes.
  const k = Math.max(0, (p - 0.35) / 0.65);
  return { x: prev.x + (target.x - prev.x) * k, y: prev.y + (target.y - prev.y) * k, r: prev.r + (target.r - prev.r) * k };
}

/** Seconds of the current phase left (active clock). */
export function phaseLeft(s: MatchState): number {
  if (s.final) return 0;
  return Math.max(0, phaseDef(s).dur - s.phaseT / 1000);
}
