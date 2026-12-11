/**
 * Game layer — shared types.
 *
 * The whole game runs client-side (the site is static): one versioned JSON
 * blob in localStorage, mutated only by the pure reducer in `engine.ts`.
 * Concepts are borrowed from server gamification engines and ported to the
 * browser:
 *  - event → rules → reward ledger (ActiDoo gengine, Gami.Fied)
 *  - tiered and secret achievements with prerequisites (gengine, Gami.Fied)
 *  - daily streaks with freezes, mystery chests with published odds (Gami.Fied)
 *  - adaptive scoring that pays more where effort is most useful (GAME)
 *  - mastery ranks per course (SkillTree)
 *  - learn → play → reflect → replay loop, last results (Game-Anything)
 *  - timed challenge mode (k8sgames)
 */

/** A spaced-repetition question captured from a lesson MCQ. */
export interface ReviewQuestion {
  question: string;
  options: string[];
  /** Indices of correct options. */
  correct: number[];
  explanation?: string;
  /** Lesson the question came from (bare slugs) and where to find it. */
  topic: string;
  lesson: string;
  href: string;
}

/** Serialized ts-fsrs card (dates are ISO strings once stored). */
export interface StoredCard {
  due: string;
  stability: number;
  difficulty: number;
  scheduled_days: number;
  learning_steps: number;
  reps: number;
  lapses: number;
  state: number;
  last_review?: string;
}

export interface DeckEntry {
  card: StoredCard;
  q: ReviewQuestion;
}

export interface DayStats {
  xp: number;
  answers: number;
  correct: number;
  lessons: number;
}

export interface QuestState {
  id: QuestId;
  progress: number;
  target: number;
  claimed: boolean;
}

export type QuestId =
  | 'xp'
  | 'correct'
  | 'combo'
  | 'lessons'
  | 'review'
  | 'perfect'
  | 'reflect'
  | 'cards'
  | 'matches'
  | 'kills'
  | 'top10';

export type ChestRarity = 'common' | 'rare' | 'epic' | 'legendary';

export interface LessonRun {
  key: string;
  startedAt: number;
  xp: number;
  correct: number;
  wrong: number;
  bestCombo: number;
  cards: number;
}

export interface LessonResult {
  key: string;
  title: string;
  href: string;
  at: number;
  xp: number;
  accuracy: number;
  bestCombo: number;
  seconds: number;
}

export interface Settings {
  sound: boolean;
  cardMode: boolean;
  dailyGoal: number;
}

export interface GameState {
  v: 1;
  xp: number;
  gems: number;
  hearts: number;
  /** Epoch ms the heart regen clock last ticked from. */
  heartsAt: number;
  streak: {
    current: number;
    best: number;
    /** Local YYYY-MM-DD of the last day that counted. */
    lastDay: string | null;
    freezes: number;
  };
  /** Per-day activity (local dates), trimmed to ~400 days. */
  days: Record<string, DayStats>;
  /** Question keys already answered: true = correct on the first try. */
  answered: Record<string, boolean>;
  /** Cards already read in card mode (keyed lesson#index). */
  cardsSeen: Record<string, 1>;
  combo: number;
  bestCombo: number;
  stats: {
    answers: number;
    correct: number;
    lessons: number;
    courses: number;
    examsPassed: number;
    reviews: number;
    chests: number;
    reflections: number;
    perfectLessons: number;
    blitzBest: number;
    zeroHeartRecoveries: number;
    /** Last Mind Standing (battle royale) career. */
    matches: number;
    wins: number;
    kills: number;
  };
  /** Bare topic slug → number of lessons finished there + last activity. */
  topics: Record<string, { lessons: number; lastAt: number }>;
  /** Lesson keys whose completion reward was already paid. */
  lessonsPaid: Record<string, 1>;
  coursesPaid: Record<string, 1>;
  examsPaid: Record<string, 1>;
  achievements: Record<string, { tier: number; at: number }>;
  quests: { day: string; items: QuestState[]; bonusClaimed: boolean };
  deck: Record<string, DeckEntry>;
  journal: { at: number; topic: string; lesson: string; title: string; text: string }[];
  ledger: { at: number; amount: number; reason: string }[];
  results: LessonResult[];
  run: LessonRun | null;
  /** Unopened chests waiting for the player. */
  chests: number;
  /** Epoch ms until which a 2× XP boost is active (comeback / first-lesson). */
  boostUntil: number;
  /** Last time any event was processed (drives comeback detection). */
  lastSeen: number;
  settings: Settings;
}

/** Everything the UI may celebrate after an event. */
export type Reward =
  | { type: 'xp'; amount: number; reason: string; boosted?: boolean }
  | { type: 'gems'; amount: number; reason: string }
  | { type: 'combo'; combo: number }
  | { type: 'comboBreak'; combo: number }
  | { type: 'heartLost'; hearts: number }
  | { type: 'heartGained'; hearts: number }
  | { type: 'outOfHearts' }
  | { type: 'level'; level: number }
  | { type: 'achievement'; id: string; tier: number }
  | { type: 'quest'; id: QuestId }
  | { type: 'questsAll' }
  | { type: 'streak'; days: number; frozen: number }
  | { type: 'streakLost'; days: number }
  | { type: 'dailyGoal'; goal: number }
  | { type: 'boost'; until: number; reason: 'comeback' | 'firstLesson' }
  | { type: 'chest'; rarity: ChestRarity; gems: number; xp: number; extra?: 'freeze' | 'hearts' }
  | { type: 'chestEarned' }
  | { type: 'lessonDone'; result: LessonResult; firstTime: boolean }
  | { type: 'courseDone'; topic: string };

export type GameEvent =
  | {
      type: 'answer';
      key: string;
      correct: boolean;
      pretest?: boolean;
      kind: string;
      topic: string;
      lesson: string;
      review?: ReviewQuestion;
    }
  | { type: 'card'; key: string }
  | { type: 'lessonStart'; key: string }
  | {
      type: 'lessonComplete';
      topic: string;
      lesson: string;
      title: string;
      href: string;
      courseLessons?: string[];
      finishedLessons?: string[];
    }
  | { type: 'exam'; topic: string; score: number; total: number; passed: boolean }
  | { type: 'review'; key: string; correct: boolean; grade?: 1 | 2 | 3 | 4 }
  | { type: 'blitz'; score: number }
  | { type: 'reflect'; topic: string; lesson: string; title: string; text: string }
  | { type: 'openChest'; roll?: number }
  | { type: 'claimQuest'; id: QuestId }
  | { type: 'buyFreeze' }
  | { type: 'buyHearts' }
  | { type: 'visit' }
  | { type: 'settings'; patch: Partial<Settings> }
  | {
      /** A finished Last Mind Standing match: XP, quests, and missed questions into the review deck. */
      type: 'match';
      xp: number;
      answers: number;
      correct: number;
      kills: number;
      placement: number;
      won: boolean;
      missed: { key: string; q: ReviewQuestion }[];
    }
  | { type: 'grant'; gems: number; chests: number; reason: string };
