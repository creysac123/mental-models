/**
 * The game reducer. Pure: `reduce(state, event, now, rand)` returns a new state
 * plus the list of rewards the UI should celebrate. No DOM, no storage — so it
 * runs under `bun test` and every rule is checkable.
 */
import { createEmptyCard, fsrs, Rating, type Card, type Grade } from 'ts-fsrs';
import {
  ACHIEVEMENTS,
  BATTLE_QUESTS,
  BOOST_MS,
  FREEZE_COST,
  HEART_REGEN_MS,
  HEARTS_COST,
  MAX_FREEZES,
  MAX_HEARTS,
  QUESTS,
  QUEST_ALL_BONUS,
  XP,
  comboMultiplier,
  levelFromXp,
  rollChest,
  type StatKey,
} from '@/lib/game/rules';
import type {
  DayStats,
  GameEvent,
  GameState,
  QuestId,
  QuestState,
  Reward,
  StoredCard,
} from '@/lib/game/types';

const DAY_MS = 86_400_000;
const MAX_DECK = 800;
const scheduler = fsrs({ enable_fuzz: false });

/* ───────────────────────── dates ───────────────────────── */

export function dayKey(ms: number): string {
  const d = new Date(ms);
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

function dayNoon(key: string): number {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d, 12).getTime();
}

/** Whole calendar days from `a` to `b` (both YYYY-MM-DD). */
export function dayDiff(a: string, b: string): number {
  return Math.round((dayNoon(b) - dayNoon(a)) / DAY_MS);
}

/* ───────────────────────── state ───────────────────────── */

export function initialState(now: number): GameState {
  return {
    v: 1,
    xp: 0,
    gems: 0,
    hearts: MAX_HEARTS,
    heartsAt: now,
    streak: { current: 0, best: 0, lastDay: null, freezes: 1 },
    days: {},
    answered: {},
    cardsSeen: {},
    combo: 0,
    bestCombo: 0,
    stats: {
      answers: 0,
      correct: 0,
      lessons: 0,
      courses: 0,
      examsPassed: 0,
      reviews: 0,
      chests: 0,
      reflections: 0,
      perfectLessons: 0,
      blitzBest: 0,
      zeroHeartRecoveries: 0,
      matches: 0,
      wins: 0,
      kills: 0,
    },
    topics: {},
    lessonsPaid: {},
    coursesPaid: {},
    examsPaid: {},
    achievements: {},
    quests: { day: '', items: [], bonusClaimed: false },
    deck: {},
    journal: [],
    ledger: [],
    results: [],
    run: null,
    chests: 0,
    boostUntil: 0,
    lastSeen: 0,
    settings: { sound: true, cardMode: true, dailyGoal: 50 },
  };
}

/** Fill any missing fields from an older/partial save. */
export function hydrate(raw: unknown, now: number): GameState {
  const base = initialState(now);
  if (!raw || typeof raw !== 'object' || (raw as GameState).v !== 1) return base;
  const r = raw as Partial<GameState>;
  return {
    ...base,
    ...r,
    streak: { ...base.streak, ...(r.streak ?? {}) },
    stats: { ...base.stats, ...(r.stats ?? {}) },
    quests: { ...base.quests, ...(r.quests ?? {}) },
    settings: { ...base.settings, ...(r.settings ?? {}) },
  } as GameState;
}

function clone(s: GameState): GameState {
  return structuredClone(s);
}

function today(s: GameState, now: number): DayStats {
  const k = dayKey(now);
  s.days[k] ??= { xp: 0, answers: 0, correct: 0, lessons: 0 };
  return s.days[k];
}

/* ───────────────────────── quests ───────────────────────── */

function hashStr(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Three deterministic quests for a day, harder as the player levels up. */
export function questsFor(day: string, level: number, deckSize: number): QuestState[] {
  let seed = hashStr(day);
  const next = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  const pool = QUESTS.filter((q) => q.id !== 'review' || deckSize >= 5);
  const picked: QuestState[] = [];
  // Always one "learn" quest so the day has a clear first move, and one
  // battle quest so reading and playing pull on each other.
  const learn = pool.filter((q) => q.id === 'lessons' || q.id === 'cards');
  const first = learn[Math.floor(next() * learn.length)];
  const battle = pool.filter((q) => BATTLE_QUESTS.includes(q.id));
  const second = battle[Math.floor(next() * battle.length)];
  const rest = pool.filter((q) => q.id !== first.id && !BATTLE_QUESTS.includes(q.id));
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [rest[i], rest[j]] = [rest[j], rest[i]];
  }
  const tierBias = level >= 15 ? 2 : level >= 6 ? 1 : 0;
  for (const def of [first, second, ...rest]) {
    if (picked.length === 3) break;
    const roll = Math.floor(next() * 2);
    const idx = Math.min(def.targets.length - 1, Math.max(0, roll + tierBias - 1));
    picked.push({ id: def.id, progress: 0, target: def.targets[idx], claimed: false });
  }
  return picked;
}

function bumpQuest(s: GameState, id: QuestId, amount: number, rewards: Reward[], mode: 'add' | 'max' = 'add') {
  for (const q of s.quests.items) {
    if (q.id !== id || q.claimed) continue;
    q.progress = mode === 'max' ? Math.max(q.progress, amount) : q.progress + amount;
    if (q.progress >= q.target) {
      q.progress = q.target;
      q.claimed = true;
      const def = QUESTS.find((d) => d.id === id);
      s.gems += def?.gems ?? 10;
      rewards.push({ type: 'quest', id });
      rewards.push({ type: 'gems', amount: def?.gems ?? 10, reason: 'quest' });
    }
  }
  if (!s.quests.bonusClaimed && s.quests.items.length > 0 && s.quests.items.every((q) => q.claimed)) {
    s.quests.bonusClaimed = true;
    s.gems += QUEST_ALL_BONUS;
    s.chests += 1;
    rewards.push({ type: 'questsAll' });
    rewards.push({ type: 'gems', amount: QUEST_ALL_BONUS, reason: 'questsAll' });
    rewards.push({ type: 'chestEarned' });
  }
}

/* ───────────────────────── time tick ───────────────────────── */

/** Regen hearts, decay/freeze the streak, roll quests, detect comebacks. */
function tick(s: GameState, now: number, rewards: Reward[]) {
  // Hearts
  if (s.hearts < MAX_HEARTS) {
    const gained = Math.floor((now - s.heartsAt) / HEART_REGEN_MS);
    if (gained > 0) {
      s.hearts = Math.min(MAX_HEARTS, s.hearts + gained);
      s.heartsAt += gained * HEART_REGEN_MS;
    }
  }
  if (s.hearts >= MAX_HEARTS) s.heartsAt = now;

  // Streak
  const k = dayKey(now);
  if (s.streak.lastDay && s.streak.current > 0) {
    const gap = dayDiff(s.streak.lastDay, k);
    if (gap > 1) {
      const missing = gap - 1;
      if (s.streak.freezes >= missing) {
        s.streak.freezes -= missing;
        // Frozen days count as kept, so yesterday is "covered".
        s.streak.lastDay = dayKey(dayNoon(k) - DAY_MS);
        rewards.push({ type: 'streak', days: s.streak.current, frozen: missing });
      } else {
        rewards.push({ type: 'streakLost', days: s.streak.current });
        s.streak.current = 0;
      }
    }
  }

  // Quests
  if (s.quests.day !== k) {
    s.quests = {
      day: k,
      items: questsFor(k, levelFromXp(s.xp), Object.keys(s.deck).length),
      bonusClaimed: false,
    };
  }

  // Comeback boost (adaptive reward for returning, inspired by GAME's
  // strategies that pay more where engagement has dropped).
  if (s.lastSeen > 0 && now - s.lastSeen > 2 * DAY_MS) {
    s.boostUntil = now + BOOST_MS;
    rewards.push({ type: 'boost', until: s.boostUntil, reason: 'comeback' });
  }
}

/* ───────────────────────── XP ───────────────────────── */

function addXp(s: GameState, raw: number, reason: string, now: number, rewards: Reward[]) {
  if (raw <= 0) return;
  const boosted = now < s.boostUntil;
  const amount = Math.round(raw * (boosted ? 2 : 1));
  const before = levelFromXp(s.xp);
  const day = today(s, now);
  const dayBefore = day.xp;
  s.xp += amount;
  day.xp += amount;
  if (s.run) s.run.xp += amount;
  s.ledger.unshift({ at: now, amount, reason });
  if (s.ledger.length > 60) s.ledger.length = 60;
  rewards.push({ type: 'xp', amount, reason, boosted });

  const after = levelFromXp(s.xp);
  for (let l = before + 1; l <= after; l++) {
    rewards.push({ type: 'level', level: l });
    s.gems += 5 * l;
  }

  // Streak: a day counts once you earn 10 XP.
  const k = dayKey(now);
  if (dayBefore < 10 && day.xp >= 10 && s.streak.lastDay !== k) {
    const gap = s.streak.lastDay ? dayDiff(s.streak.lastDay, k) : Infinity;
    s.streak.current = gap === 1 ? s.streak.current + 1 : 1;
    s.streak.best = Math.max(s.streak.best, s.streak.current);
    s.streak.lastDay = k;
    rewards.push({ type: 'streak', days: s.streak.current, frozen: 0 });
  }

  // Daily goal
  const goal = s.settings.dailyGoal;
  if (dayBefore < goal && day.xp >= goal) {
    s.gems += 10;
    rewards.push({ type: 'dailyGoal', goal });
  }

  bumpQuest(s, 'xp', amount, rewards);
}

/* ───────────────────────── achievements ───────────────────────── */

export function statValue(s: GameState, stat: StatKey): number {
  switch (stat) {
    case 'streak':
      return s.streak.best;
    case 'bestCombo':
      return s.bestCombo;
    case 'topics':
      return Object.keys(s.topics).length;
    case 'level':
      return levelFromXp(s.xp);
    default:
      return s.stats[stat];
  }
}

function checkAchievements(s: GameState, now: number, rewards: Reward[]) {
  for (const def of ACHIEVEMENTS) {
    const value = statValue(s, def.stat);
    const tier = def.tiers.filter((t) => value >= t).length;
    const had = s.achievements[def.id]?.tier ?? 0;
    if (tier > had) {
      s.achievements[def.id] = { tier, at: now };
      for (let t = had + 1; t <= tier; t++) {
        rewards.push({ type: 'achievement', id: def.id, tier: t });
        s.gems += 10 * t;
      }
    }
  }
}

/* ───────────────────────── spaced repetition ───────────────────────── */

function toCard(c: StoredCard): Card {
  return {
    ...c,
    due: new Date(c.due),
    last_review: c.last_review ? new Date(c.last_review) : undefined,
  } as Card;
}

function fromCard(c: Card): StoredCard {
  return {
    due: new Date(c.due).toISOString(),
    stability: c.stability,
    difficulty: c.difficulty,
    scheduled_days: c.scheduled_days,
    learning_steps: c.learning_steps,
    reps: c.reps,
    lapses: c.lapses,
    state: c.state,
    last_review: c.last_review ? new Date(c.last_review).toISOString() : undefined,
  };
}

export function schedule(card: StoredCard, grade: Grade, now: number): StoredCard {
  return fromCard(scheduler.next(toCard(card), new Date(now), grade).card);
}

export function dueCards(s: GameState, now: number): string[] {
  return Object.entries(s.deck)
    .filter(([, e]) => new Date(e.card.due).getTime() <= now)
    .sort((a, b) => new Date(a[1].card.due).getTime() - new Date(b[1].card.due).getTime())
    .map(([k]) => k);
}

/* ───────────────────────── reducer ───────────────────────── */

export interface ReduceResult {
  state: GameState;
  rewards: Reward[];
}

export function reduce(prev: GameState, event: GameEvent, now: number, rand: () => number = Math.random): ReduceResult {
  const s = clone(prev);
  const rewards: Reward[] = [];
  tick(s, now, rewards);

  switch (event.type) {
    case 'visit':
      break;

    case 'settings':
      s.settings = { ...s.settings, ...event.patch };
      break;

    case 'answer': {
      const seen = s.answered[event.key];
      if (event.pretest) {
        if (seen === undefined) {
          s.answered[event.key] = event.correct;
          if (event.correct) addXp(s, XP.pretestCorrect, 'pretest', now, rewards);
        }
        break;
      }
      if (seen !== undefined) {
        // A retry: a small reward for fixing a miss, nothing to farm.
        if (seen === false && event.correct) {
          s.answered[event.key] = true;
          addXp(s, XP.retryCorrect, 'retry', now, rewards);
        }
        break;
      }
      s.answered[event.key] = event.correct;
      s.stats.answers += 1;
      // A final exam is already graded and irreversible: no hearts at stake.
      const graded = event.kind === 'exam';
      const day = today(s, now);
      day.answers += 1;

      if (event.correct) {
        s.combo += 1;
        s.bestCombo = Math.max(s.bestCombo, s.combo);
        s.stats.correct += 1;
        day.correct += 1;
        if (s.run) {
          s.run.correct += 1;
          s.run.bestCombo = Math.max(s.run.bestCombo, s.combo);
        }
        if (s.combo >= 3) rewards.push({ type: 'combo', combo: s.combo });
        if (s.hearts > 0 || graded) {
          addXp(s, (graded ? XP.examCorrect : XP.correct) * comboMultiplier(s.combo), 'correct', now, rewards);
        }
        bumpQuest(s, 'correct', 1, rewards);
        bumpQuest(s, 'combo', s.combo, rewards, 'max');
      } else {
        if (s.combo >= 3) rewards.push({ type: 'comboBreak', combo: s.combo });
        s.combo = 0;
        if (s.run) s.run.wrong += 1;
        if (s.hearts > 0 && !graded) {
          if (s.hearts === MAX_HEARTS) s.heartsAt = now;
          s.hearts -= 1;
          rewards.push({ type: 'heartLost', hearts: s.hearts });
          if (s.hearts === 0) rewards.push({ type: 'outOfHearts' });
        }
      }

      if (event.review && !s.deck[event.key] && Object.keys(s.deck).length < MAX_DECK) {
        const fresh = fromCard(createEmptyCard(new Date(now)));
        s.deck[event.key] = {
          card: schedule(fresh, event.correct ? Rating.Good : Rating.Again, now),
          q: event.review,
        };
      }
      break;
    }

    case 'card':
      if (!s.cardsSeen[event.key]) {
        s.cardsSeen[event.key] = 1;
        if (s.run) s.run.cards += 1;
        addXp(s, XP.card, 'card', now, rewards);
        bumpQuest(s, 'cards', 1, rewards);
      }
      break;

    case 'lessonStart':
      if (!s.run || s.run.key !== event.key) {
        s.run = { key: event.key, startedAt: now, xp: 0, correct: 0, wrong: 0, bestCombo: 0, cards: 0 };
      }
      break;

    case 'lessonComplete': {
      const key = `${event.topic}/${event.lesson}`;
      const firstTime = !s.lessonsPaid[key];
      const run = s.run && s.run.key === key ? s.run : null;
      if (firstTime) {
        s.lessonsPaid[key] = 1;
        s.stats.lessons += 1;
        const day = today(s, now);
        const firstLessonToday = day.lessons === 0;
        day.lessons += 1;
        const newTopic = !s.topics[event.topic];
        s.topics[event.topic] = {
          lessons: (s.topics[event.topic]?.lessons ?? 0) + 1,
          lastAt: now,
        };
        addXp(s, XP.lesson, 'lesson', now, rewards);
        if (newTopic) addXp(s, XP.newCourse, 'newCourse', now, rewards);
        if (run && run.wrong === 0 && run.correct >= 1) {
          s.stats.perfectLessons += 1;
          addXp(s, XP.perfect, 'perfect', now, rewards);
          bumpQuest(s, 'perfect', 1, rewards);
        }
        bumpQuest(s, 'lessons', 1, rewards);
        s.chests += 1;
        rewards.push({ type: 'chestEarned' });
        if (firstLessonToday && now >= s.boostUntil) {
          s.boostUntil = now + BOOST_MS;
          rewards.push({ type: 'boost', until: s.boostUntil, reason: 'firstLesson' });
        }
        if (
          event.courseLessons &&
          event.finishedLessons &&
          !s.coursesPaid[event.topic] &&
          event.courseLessons.length > 0 &&
          event.courseLessons.every((l) => event.finishedLessons!.includes(l))
        ) {
          s.coursesPaid[event.topic] = 1;
          s.stats.courses += 1;
          addXp(s, XP.course, 'course', now, rewards);
          s.gems += 50;
          rewards.push({ type: 'courseDone', topic: event.topic });
        }
      }
      const answered = run ? run.correct + run.wrong : 0;
      const result = {
        key,
        title: event.title,
        href: event.href,
        at: now,
        xp: run?.xp ?? 0,
        accuracy: answered ? Math.round((run!.correct / answered) * 100) : 100,
        bestCombo: run?.bestCombo ?? 0,
        seconds: run ? Math.round((now - run.startedAt) / 1000) : 0,
      };
      s.results.unshift(result);
      if (s.results.length > 20) s.results.length = 20;
      rewards.push({ type: 'lessonDone', result, firstTime });
      s.run = null;
      break;
    }

    case 'exam':
      if (event.passed && !s.examsPaid[event.topic]) {
        s.examsPaid[event.topic] = 1;
        s.stats.examsPassed += 1;
        addXp(s, XP.exam, 'exam', now, rewards);
        s.gems += 40;
        rewards.push({ type: 'gems', amount: 40, reason: 'exam' });
      }
      break;

    case 'review': {
      const entry = s.deck[event.key];
      if (!entry) break;
      const grade = (event.grade ?? (event.correct ? Rating.Good : Rating.Again)) as Grade;
      entry.card = schedule(entry.card, grade, now);
      s.stats.reviews += 1;
      bumpQuest(s, 'review', 1, rewards);
      if (event.correct) {
        addXp(s, XP.review, 'review', now, rewards);
        if (s.hearts < MAX_HEARTS) {
          if (s.hearts === 0) s.stats.zeroHeartRecoveries += 1;
          s.hearts += 1;
          rewards.push({ type: 'heartGained', hearts: s.hearts });
        }
      }
      break;
    }

    case 'match': {
      s.stats.matches += 1;
      if (event.won) s.stats.wins += 1;
      s.stats.kills += event.kills;
      s.stats.answers += event.answers;
      s.stats.correct += event.correct;
      const d = today(s, now);
      d.answers += event.answers;
      d.correct += event.correct;
      addXp(s, event.xp, 'match', now, rewards);
      bumpQuest(s, 'matches', 1, rewards);
      if (event.kills > 0) bumpQuest(s, 'kills', event.kills, rewards);
      if (event.placement <= 10) bumpQuest(s, 'top10', 1, rewards);
      if (event.correct > 0) bumpQuest(s, 'correct', event.correct, rewards);
      // Every question that beat you in a fight comes back in review.
      for (const m of event.missed) {
        if (s.deck[m.key] || Object.keys(s.deck).length >= MAX_DECK) continue;
        const fresh = fromCard(createEmptyCard(new Date(now)));
        s.deck[m.key] = { card: schedule(fresh, Rating.Again, now), q: m.q };
      }
      break;
    }

    case 'grant':
      if (event.gems > 0) {
        s.gems += event.gems;
        rewards.push({ type: 'gems', amount: event.gems, reason: event.reason });
      }
      if (event.chests > 0) {
        s.chests += event.chests;
        rewards.push({ type: 'chestEarned' });
      }
      break;

    case 'blitz':
      s.stats.blitzBest = Math.max(s.stats.blitzBest, event.score);
      addXp(s, event.score * XP.blitzPerPoint, 'blitz', now, rewards);
      break;

    case 'reflect': {
      const text = event.text.trim();
      if (text.length < 3) break;
      s.journal.unshift({ at: now, topic: event.topic, lesson: event.lesson, title: event.title, text: text.slice(0, 600) });
      if (s.journal.length > 200) s.journal.length = 200;
      s.stats.reflections += 1;
      addXp(s, XP.reflect, 'reflect', now, rewards);
      bumpQuest(s, 'reflect', 1, rewards);
      break;
    }

    case 'openChest': {
      if (s.chests <= 0) break;
      s.chests -= 1;
      s.stats.chests += 1;
      const prize = rollChest(event.roll ?? rand());
      s.gems += prize.gems;
      if (prize.xp) addXp(s, prize.xp, 'chest', now, rewards);
      if (prize.extra === 'freeze') {
        if (s.streak.freezes < MAX_FREEZES) s.streak.freezes += 1;
        else s.gems += 50;
      } else if (prize.extra === 'hearts') {
        s.hearts = MAX_HEARTS;
        s.heartsAt = now;
      }
      rewards.push({ type: 'chest', ...prize });
      break;
    }

    case 'claimQuest':
      break;

    case 'buyFreeze':
      if (s.gems >= FREEZE_COST && s.streak.freezes < MAX_FREEZES) {
        s.gems -= FREEZE_COST;
        s.streak.freezes += 1;
      }
      break;

    case 'buyHearts':
      if (s.gems >= HEARTS_COST && s.hearts < MAX_HEARTS) {
        if (s.hearts === 0) s.stats.zeroHeartRecoveries += 1;
        s.gems -= HEARTS_COST;
        s.hearts = MAX_HEARTS;
        s.heartsAt = now;
        rewards.push({ type: 'heartGained', hearts: s.hearts });
      }
      break;
  }

  checkAchievements(s, now, rewards);
  s.lastSeen = now;

  // Trim the heatmap to ~400 days.
  const keys = Object.keys(s.days);
  if (keys.length > 400) {
    keys.sort();
    for (const k of keys.slice(0, keys.length - 400)) delete s.days[k];
  }
  return { state: s, rewards };
}

/** Milliseconds until the next heart regenerates (0 when full). */
export function nextHeartIn(s: GameState, now: number): number {
  if (s.hearts >= MAX_HEARTS) return 0;
  return Math.max(0, HEART_REGEN_MS - ((now - s.heartsAt) % HEART_REGEN_MS));
}
