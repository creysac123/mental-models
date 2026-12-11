import { describe, expect, test } from 'bun:test';
import { emptyBank, mergeBank } from '@/lib/royale/bank';
import { MODES, REGIONS, REGION_CELLS, placementPoints, regionAt } from '@/lib/royale/config';
import { aliveCount, createMatch, noiseCircle, step, type MatchCtx } from '@/lib/royale/match';
import { applyMatch, initialProfile, passTier, rankOf, seasonInfo } from '@/lib/royale/profile';
import { lcg } from '@/lib/royale/names';
import type { Action, Bank, MatchState, RegionId, TopicMeta } from '@/lib/royale/types';

/** Two topics per region, 12 questions each; the right answer is always the option "ok". */
function fixture(seed = 7): MatchCtx {
  const bank = emptyBank();
  const topics: Record<string, TopicMeta> = {};
  const regionTopics = {} as Record<RegionId, string[]>;
  for (const r of REGIONS) {
    const slugs = [`${r.id}-a`, `${r.id}-b`];
    regionTopics[r.id] = slugs;
    const file: Bank = { v: 1, topics: slugs.map((s) => ({ s, L: ['01-x', 'final-exam'] })), qs: [] };
    slugs.forEach((s, t) => {
      topics[s] = {
        slug: s,
        title: `${s}: model`,
        short: s,
        tagline: 'tag',
        description: 'desc',
        icon: '🧠',
        level: (t * 2) as 0 | 2,
        region: r.id,
        href: `/${s}`,
        lessons: [{ slug: '01-x', title: 'x', href: `/${s}/01-x` }],
      };
      for (let i = 0; i < 12; i++)
        file.qs.push({ t, l: i % 2, q: `${s} question ${i} words words words`, o: ['no', 'ok', 'nope'], c: 1, e: 'why', k: i % 3 === 0 ? 2 : 0 });
    });
    mergeBank(bank, r.id, file);
  }
  return { bank, topics, regionTopics, mastery: () => ({ lessons: 0, total: 8, exam: false }), rand: lcg(seed) };
}

function newMatch(ctx: MatchCtx, mode: 'royale' | 'rapid' = 'rapid', pressure = 1) {
  return createMatch({ mode, callsign: 'Tester', lang: 'en', pressure, nemesis: null, seed: 3 }, ctx);
}

/** Drive a match with a policy until it ends (or a step budget runs out). */
function play(ctx: MatchCtx, s: MatchState, answer: (correctIdx: number) => number | null, maxSteps = 6000) {
  const go = (a: Action) => (s = step(s, a, ctx).s);
  go({ a: 'land', region: 'bayou' });
  for (let i = 0; i < maxSteps && s.stage.k !== 'over'; i++) {
    const st = s.stage;
    if (st.k === 'loot') {
      const w = st.items.findIndex((it) => it.kind === 'weapon' && !it.taken && !it.left);
      if (w >= 0) go({ a: 'take', i: w });
      else go({ a: 'lootDone' });
    } else if (st.k === 'choose') {
      if (s.hp < 60 && s.items.bandage > 0) go({ a: 'use', item: 'bandage' });
      go({ a: 'move', i: 0 });
    } else if (st.k === 'fight' || st.k === 'knocked') {
      if (st.ex.result) go({ a: 'next' });
      else {
        const pick = answer(ctx.bank.qs[st.ex.qi].c);
        if (pick === null) go({ a: 'tick', dt: 500 });
        else {
          go({ a: 'tick', dt: 400 });
          if ((s.stage.k === 'fight' || s.stage.k === 'knocked') && !s.stage.ex.result) go({ a: 'answer', pick });
        }
      }
    }
  }
  return s;
}

describe('map', () => {
  test('every region owns a cell and its seed point', () => {
    for (const r of REGIONS) {
      expect(REGION_CELLS[r.id].length).toBeGreaterThan(2);
      expect(regionAt(r.x, r.y)).toBe(r.id);
    }
  });
});

describe('match setup', () => {
  test('creates the full lobby with heat on every region', () => {
    const ctx = fixture();
    const s = newMatch(ctx, 'royale');
    expect(s.bots.length).toBe(MODES.royale.players - 1);
    expect(aliveCount(s)).toBe(100);
    expect(Object.values(s.heat).reduce((a, b) => a + b, 0)).toBe(99);
    expect(new Set(s.bots.map((b) => b.name)).size).toBe(99);
    expect(s.zones.length).toBe(MODES.royale.phases.length + 1);
    for (let i = 1; i < s.zones.length; i++) expect(s.zones[i].r).toBeLessThan(s.zones[i - 1].r);
  });

  test('landing always offers a model to equip', () => {
    for (let seed = 1; seed < 20; seed++) {
      const ctx = fixture(seed);
      const s = step(newMatch(ctx), { a: 'land', region: 'peaks' }, ctx).s;
      expect(s.stage.k).toBe('loot');
      if (s.stage.k === 'loot') expect(s.stage.items.some((i) => i.kind === 'weapon')).toBe(true);
      expect(s.weapons[0]).not.toBeNull();
    }
  });
});

describe('time', () => {
  test('the Noise pauses while you read loot and runs while you choose', () => {
    const ctx = fixture();
    let s = step(newMatch(ctx), { a: 'land', region: 'docks' }, ctx).s;
    const t0 = s.t;
    s = step(s, { a: 'tick', dt: 400 }, ctx).s;
    expect(s.t).toBe(t0); // reading loot
    while (s.stage.k !== 'choose') {
      if (s.stage.k === 'loot') s = step(s, { a: 'lootDone' }, ctx).s;
      else if (s.stage.k === 'fight') s = step(s, s.stage.ex.result ? { a: 'next' } : { a: 'answer', pick: 1 }, ctx).s;
    }
    s = step(s, { a: 'tick', dt: 400 }, ctx).s;
    expect(s.phaseT).toBe(400);
  });

  test('a timeout costs more than a wrong answer and helmets soften it', () => {
    const ctx = fixture();
    let s = step(newMatch(ctx), { a: 'land', region: 'ridge' }, ctx).s;
    s = step(s, { a: 'lootDone' }, ctx).s;
    if (s.stage.k !== 'choose') return; // landed into a fight: covered elsewhere
    s = step(s, { a: 'move', i: 0 }, ctx).s;
    if (s.stage.k !== 'fight') throw new Error('expected a fight');
    const dmg = s.stage.enemy.dmg;
    const vest = s.gear.vest;
    const out = step(s, { a: 'tick', dt: 500 * 80 }, ctx).s; // clamped to 500ms
    expect(out.hp).toBe(s.hp);
    let t = s;
    for (let i = 0; i < 100 && t.stage.k === 'fight' && !t.stage.ex.result; i++) t = step(t, { a: 'tick', dt: 500 }, ctx).s;
    if (t.stage.k !== 'fight') throw new Error('expected a fight');
    expect(t.stage.ex.result?.picked).toBeNull();
    const vestCut = [0, 0.2, 0.32, 0.45][vest];
    expect(t.stage.ex.result?.taken).toBe(Math.max(1, Math.round(dmg * s.pressure * 1.5 * (1 - vestCut))));
  });
});

describe('full matches', () => {
  test('a player who knows every answer wins', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const ctx = fixture(seed);
      const s = play(ctx, newMatch(ctx, 'rapid'), (c) => c);
      expect(s.stage).toEqual({ k: 'over', won: true });
      expect(s.placement).toBe(1);
      expect(s.kills).toBeGreaterThan(0);
      expect(aliveCount(s)).toBe(1);
    }
  });

  test('the royale also resolves to a winner with perfect play', () => {
    const ctx = fixture(11);
    const s = play(ctx, newMatch(ctx, 'royale'), (c) => c, 20000);
    expect(s.stage).toEqual({ k: 'over', won: true });
  });

  test('a player who always misses is eliminated, gets one second wind, and places by survivors', () => {
    const ctx = fixture(9);
    const s = play(ctx, newMatch(ctx, 'rapid'), (c) => (c + 1) % 3);
    expect(s.stage).toEqual({ k: 'over', won: false });
    expect(s.secondWind).toBe(false);
    expect(s.placement).toBeGreaterThan(1);
    expect(s.killer).not.toBeNull();
    expect(s.log.some((l) => l.mode === 'revive')).toBe(true);
  });

  test('no question repeats inside one match', () => {
    const ctx = fixture(4);
    const s = play(ctx, newMatch(ctx, 'royale'), (c) => c, 20000);
    const seen = s.log.map((l) => l.qi);
    expect(new Set(seen).size).toBe(seen.length);
  });

  test('the Noise boundary shrinks toward the current circle', () => {
    const ctx = fixture();
    const s = newMatch(ctx, 'royale');
    const early = noiseCircle({ ...s, phaseT: 0 });
    const late = noiseCircle({ ...s, phaseT: MODES.royale.phases[0].dur * 1000 });
    expect(late.r).toBeLessThan(early.r);
    expect(late.r).toBeCloseTo(s.zones[0].r, 5);
  });
});

describe('profile', () => {
  test('placement RP maps any lobby size onto the 100-player scale', () => {
    expect(placementPoints(1, 100)).toBe(50);
    expect(placementPoints(1, 30)).toBe(50);
    expect(placementPoints(2, 30)).toBe(25);
    expect(placementPoints(30, 30)).toBe(0);
    expect(placementPoints(10, 100)).toBe(17);
  });

  test('ranks split into three divisions and climb with RP', () => {
    expect(rankOf(0)).toMatchObject({ division: 3, index: 0 });
    expect(rankOf(299).index).toBe(0);
    expect(rankOf(300)).toMatchObject({ index: 1, division: 3 });
    expect(rankOf(5000).nextAt).toBeNull();
  });

  test('a win pays placement, kills and the first-win bonus, and clears the nemesis', () => {
    const ctx = fixture(2);
    const s = play(ctx, newMatch(ctx, 'royale'), (c) => c, 20000);
    const p0 = { ...initialProfile(), nemesis: { name: 'X', qkey: null } };
    const out = applyMatch(p0, s, ctx.bank, Date.UTC(2026, 11, 11, 12), 300);
    expect(out.rp).toBe(50 + Math.min(60, s.kills * 6) + 25);
    expect(out.profile.stats.wins).toBe(1);
    expect(out.profile.nemesis).toBeNull();
    expect(out.firstWin).toBe(true);
    expect(out.newModels.length).toBeGreaterThan(0);
  });

  test('losing records who eliminated you and with which question', () => {
    const ctx = fixture(9);
    const s = play(ctx, newMatch(ctx, 'rapid'), (c) => (c + 1) % 3);
    const out = applyMatch(initialProfile(), s, ctx.bank, Date.now(), 120);
    if (s.killer && s.killer.bot >= 0) {
      expect(out.profile.nemesis?.name).toBe(s.bots[s.killer.bot].name);
      expect(out.profile.nemesis?.qkey).toContain('#');
    }
  });

  test('an unclear question can be swapped for a fresh one, three times a match', () => {
    const ctx = fixture(6);
    let s = step(newMatch(ctx, 'royale'), { a: 'land', region: 'peaks' }, ctx).s;
    // Walk to the first question.
    for (let i = 0; i < 50 && s.stage.k !== 'fight'; i++) {
      const st = s.stage;
      if (st.k === 'loot') s = step(s, { a: 'lootDone' }, ctx).s;
      else if (st.k === 'choose') s = step(s, { a: 'move', i: 0 }, ctx).s;
    }
    expect(s.stage.k).toBe('fight');
    const seen = new Set<number>();
    for (let n = 3; n > 0; n--) {
      const st = s.stage;
      if (st.k !== 'fight') throw new Error('left the fight');
      seen.add(st.ex.qi);
      s = step(s, { a: 'tick', dt: 1500 }, ctx).s;
      s = step(s, { a: 'skip' }, ctx).s;
      const after = s.stage;
      if (after.k !== 'fight') throw new Error('left the fight');
      expect(seen.has(after.ex.qi)).toBe(false);
      expect(after.ex.startT).toBe(s.t);
      expect(s.skips).toBe(n - 1);
    }
    const before = s;
    expect(step(before, { a: 'skip' }, ctx).s.stage).toEqual(before.stage);
  });

  test('leaving mid-match counts as an elimination at the current place, with no nemesis', () => {
    const ctx = fixture(4);
    let s = step(newMatch(ctx, 'royale'), { a: 'land', region: 'docks' }, ctx).s;
    const before = s.alive;
    s = step(s, { a: 'forfeit' }, ctx).s;
    expect(s.stage).toEqual({ k: 'over', won: false });
    expect(s.placement).toBe(before);
    expect(s.killer).toEqual({ bot: -1, qi: null, noise: false });
    expect(step(s, { a: 'forfeit' }, ctx).s.placement).toBe(before);
    const out = applyMatch(initialProfile(), s, ctx.bank, Date.now(), 30);
    expect(out.profile.nemesis).toBeNull();
    expect(out.profile.stats.matches).toBe(1);
  });

  test('revenge: the nemesis drops into the next lobby and their question comes back first', () => {
    const ctx = fixture(5);
    const key = ctx.bank.qs[30].key;
    let s = createMatch(
      { mode: 'rapid', callsign: 'Tester', lang: 'en', pressure: 1, nemesis: { name: 'SunkCostSam', qkey: key }, seed: 3 },
      ctx,
    );
    expect(s.bots.some((b) => b.name === 'SunkCostSam')).toBe(true);
    s = step(s, { a: 'land', region: 'plaza' }, ctx).s;
    for (let i = 0; i < 50 && s.stage.k !== 'choose'; i++) {
      if (s.stage.k === 'loot') s = step(s, { a: 'lootDone' }, ctx).s;
      else if (s.stage.k === 'fight') s = step(s, s.stage.ex.result ? { a: 'next' } : { a: 'answer', pick: 1 }, ctx).s;
    }
    if (s.stage.k !== 'choose') throw new Error('expected choose');
    const hunt = s.stage.moves[0];
    expect(hunt.kind).toBe('hunt');
    if (hunt.kind === 'hunt') expect(s.bots[hunt.bot].name).toBe('SunkCostSam');
    s = step(s, { a: 'move', i: 0 }, ctx).s;
    if (s.stage.k !== 'fight') throw new Error('expected fight');
    expect(s.stage.enemy.tag).toBe('revenge');
    expect(s.stage.ex.qi).toBe(30);
  });

  test('season pass tiers and names', () => {
    expect(passTier(0)).toEqual({ tier: 0, into: 0, max: false });
    expect(passTier(450)).toEqual({ tier: 2, into: 50, max: false });
    expect(passTier(999999).max).toBe(true);
    const info = seasonInfo(new Date(2026, 11, 11).getTime(), 'en');
    expect(info.number).toBe(12);
    expect(info.daysLeft).toBe(21);
  });
});
