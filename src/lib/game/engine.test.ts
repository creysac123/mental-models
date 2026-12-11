import { describe, expect, test } from 'bun:test';
import { dayKey, dueCards, initialState, questsFor, reduce } from '@/lib/game/engine';
import { CHEST_ODDS, HEART_REGEN_MS, MAX_HEARTS, levelFromXp, rollChest, xpForLevel } from '@/lib/game/rules';
import type { GameEvent, GameState } from '@/lib/game/types';

const T0 = new Date(2026, 0, 10, 10, 0, 0).getTime();
const DAY = 86_400_000;

function run(state: GameState, events: GameEvent[], now = T0) {
  let s = state;
  const all = [];
  for (const e of events) {
    const r = reduce(s, e, now, () => 0.5);
    s = r.state;
    all.push(...r.rewards);
  }
  return { s, rewards: all };
}

const ans = (key: string, correct: boolean, extra: Partial<Extract<GameEvent, { type: 'answer' }>> = {}): GameEvent => ({
  type: 'answer',
  key,
  correct,
  kind: 'mcq',
  topic: 't',
  lesson: 'l',
  ...extra,
});

describe('levels', () => {
  test('curve is monotonic and invertible', () => {
    for (let l = 1; l < 80; l++) {
      expect(xpForLevel(l + 1)).toBeGreaterThan(xpForLevel(l));
      expect(levelFromXp(xpForLevel(l))).toBe(l);
      expect(levelFromXp(xpForLevel(l + 1) - 1)).toBe(l);
    }
  });
});

describe('answers', () => {
  test('first correct answer pays 10 XP; repeats cannot be farmed', () => {
    const { s } = run(initialState(T0), [ans('a', true), ans('a', true), ans('a', true)]);
    expect(s.xp).toBe(10);
    expect(s.stats.correct).toBe(1);
  });

  test('combo multiplies XP and a miss breaks it', () => {
    const { s, rewards } = run(initialState(T0), [
      ans('1', true),
      ans('2', true),
      ans('3', true), // ×1.2
      ans('4', false),
    ]);
    expect(s.xp).toBe(10 + 10 + 12);
    expect(s.combo).toBe(0);
    expect(rewards.some((r) => r.type === 'comboBreak')).toBe(true);
  });

  test('wrong answers cost hearts; at zero hearts XP pauses', () => {
    const wrongs = Array.from({ length: MAX_HEARTS }, (_, i) => ans(`w${i}`, false));
    const { s, rewards } = run(initialState(T0), [...wrongs, ans('ok', true)]);
    expect(s.hearts).toBe(0);
    expect(rewards.some((r) => r.type === 'outOfHearts')).toBe(true);
    expect(s.xp).toBe(0);
  });

  test('final-exam answers never cost hearts', () => {
    const { s } = run(initialState(T0), [ans('e1', false, { kind: 'exam' }), ans('e2', true, { kind: 'exam' })]);
    expect(s.hearts).toBe(MAX_HEARTS);
    expect(s.xp).toBe(5);
  });

  test('pretest guesses never cost hearts', () => {
    const { s } = run(initialState(T0), [ans('p', false, { pretest: true })]);
    expect(s.hearts).toBe(MAX_HEARTS);
  });

  test('fixing a missed question pays a small retry bonus once', () => {
    const { s } = run(initialState(T0), [ans('x', false), ans('x', true), ans('x', true)]);
    expect(s.xp).toBe(2);
  });
});

describe('hearts', () => {
  test('regenerate one per interval', () => {
    const { s } = run(initialState(T0), [ans('a', false), ans('b', false)]);
    expect(s.hearts).toBe(MAX_HEARTS - 2);
    const later = reduce(s, { type: 'visit' }, T0 + HEART_REGEN_MS + 1000).state;
    expect(later.hearts).toBe(MAX_HEARTS - 1);
    const full = reduce(later, { type: 'visit' }, T0 + HEART_REGEN_MS * 5).state;
    expect(full.hearts).toBe(MAX_HEARTS);
  });

  test('correct reviews refill hearts', () => {
    const q = { question: 'Q', options: ['a', 'b'], correct: [0], topic: 't', lesson: 'l', href: '/t/l' };
    const { s } = run(initialState(T0), [ans('a', false, { review: q })]);
    expect(s.hearts).toBe(MAX_HEARTS - 1);
    const r = reduce(s, { type: 'review', key: 'a', correct: true }, T0 + 1000).state;
    expect(r.hearts).toBe(MAX_HEARTS);
    expect(r.stats.reviews).toBe(1);
  });
});

describe('streaks', () => {
  test('extend on consecutive days and break after a gap', () => {
    let s = run(initialState(T0), [ans('a', true)]).s;
    expect(s.streak.current).toBe(1);
    s = run(s, [ans('b', true)], T0 + DAY).s;
    expect(s.streak.current).toBe(2);
    s.streak.freezes = 0;
    const r = reduce(s, { type: 'visit' }, T0 + 4 * DAY);
    expect(r.state.streak.current).toBe(0);
    expect(r.rewards.some((x) => x.type === 'streakLost')).toBe(true);
  });

  test('a freeze covers a missed day', () => {
    let s = run(initialState(T0), [ans('a', true)]).s;
    expect(s.streak.freezes).toBe(1);
    s = reduce(s, { type: 'visit' }, T0 + 2 * DAY).state; // missed one day
    expect(s.streak.freezes).toBe(0);
    s = run(s, [ans('b', true)], T0 + 2 * DAY).s;
    expect(s.streak.current).toBe(2);
  });
});

describe('lessons', () => {
  const done: GameEvent = { type: 'lessonComplete', topic: 't', lesson: 'l', title: 'L', href: '/t/l' };

  test('completion pays once and drops a chest', () => {
    const { s } = run(initialState(T0), [{ type: 'lessonStart', key: 't/l' }, ans('a', true), done, done]);
    expect(s.stats.lessons).toBe(1);
    expect(s.chests).toBe(1);
    expect(s.stats.perfectLessons).toBe(1);
  });

  test('finishing the last lesson completes the course', () => {
    const { s, rewards } = run(initialState(T0), [
      { ...done, courseLessons: ['k', 'l'], finishedLessons: ['k', 'l'] } as GameEvent,
    ]);
    expect(s.stats.courses).toBe(1);
    expect(rewards.some((r) => r.type === 'courseDone')).toBe(true);
  });

  test('first lesson of the day starts a 2× boost', () => {
    const { s, rewards } = run(initialState(T0), [done]);
    expect(s.boostUntil).toBeGreaterThan(T0);
    expect(rewards.some((r) => r.type === 'boost')).toBe(true);
    const r = reduce(s, ans('z', true), T0 + 1000).state;
    expect(r.xp - s.xp).toBe(20);
  });
});

describe('chests', () => {
  test('published odds sum to 1', () => {
    expect(CHEST_ODDS.reduce((a, o) => a + o.p, 0)).toBeCloseTo(1, 10);
  });
  test('rolls map to rarities', () => {
    expect(rollChest(0).rarity).toBe('common');
    expect(rollChest(0.7).rarity).toBe('rare');
    expect(rollChest(0.95).rarity).toBe('epic');
    expect(rollChest(0.995).rarity).toBe('legendary');
  });
  test('opening spends a chest and pays gems', () => {
    const s0 = { ...initialState(T0), chests: 1 };
    const r = reduce(s0, { type: 'openChest', roll: 0.1 }, T0);
    expect(r.state.chests).toBe(0);
    expect(r.state.gems).toBeGreaterThan(0);
  });
});

describe('quests and deck', () => {
  test('three distinct deterministic quests per day', () => {
    const a = questsFor('2026-01-10', 1, 0);
    const b = questsFor('2026-01-10', 1, 0);
    expect(a).toEqual(b);
    expect(new Set(a.map((q) => q.id)).size).toBe(3);
    expect(a.some((q) => q.id === 'review')).toBe(false);
  });

  test('missed questions become due for review soon', () => {
    const q = { question: 'Q', options: ['a', 'b'], correct: [0], topic: 't', lesson: 'l', href: '/t/l' };
    const { s } = run(initialState(T0), [ans('m', false, { review: q })]);
    expect(s.deck.m).toBeDefined();
    expect(dueCards(s, T0 + 60 * 60 * 1000)).toContain('m');
    expect(dayKey(T0)).toBe('2026-01-10');
  });
});

describe('battle royale bridge', () => {
  const missed = {
    key: 'inversion/01-x#abc',
    q: { question: 'Q?', options: ['a', 'b'], correct: [1], topic: 'inversion', lesson: '01-x', href: '/inversion/01-x' },
  };

  test('every day has one learn quest and one battle quest', () => {
    for (let d = 0; d < 30; d++) {
      const ids = questsFor(dayKey(T0 + d * DAY), 3, 10).map((q) => q.id);
      expect(ids.some((id) => id === 'lessons' || id === 'cards')).toBe(true);
      expect(ids.some((id) => id === 'matches' || id === 'kills' || id === 'top10')).toBe(true);
    }
  });

  test('a match pays XP, counts the career and sends missed questions to review', () => {
    const { s } = run(initialState(T0), [
      { type: 'match', xp: 80, answers: 12, correct: 9, kills: 4, placement: 1, won: true, missed: [missed] },
    ]);
    expect(s.xp).toBeGreaterThanOrEqual(80);
    expect(s.stats).toMatchObject({ matches: 1, wins: 1, kills: 4, answers: 12, correct: 9 });
    expect(s.deck[missed.key]).toBeDefined();
    expect(dueCards(s, T0 + 60 * 60 * 1000)).toContain(missed.key);
    expect(s.achievements.champion?.tier).toBe(1);
  });

  test('season rewards grant gems and chests', () => {
    const base = initialState(T0);
    const { s } = run(base, [{ type: 'grant', gems: 30, chests: 1, reason: 'pass' }]);
    expect(s.gems).toBe(base.gems + 30);
    expect(s.chests).toBe(base.chests + 1);
  });
});
