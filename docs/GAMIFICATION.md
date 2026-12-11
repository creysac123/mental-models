# 🎮 Gamification layer

The site plays like a game. It's built for people who struggle to focus on long pages: one idea per
screen, instant feedback on every answer, and a reason to come back tomorrow.

Everything runs **in the browser** (the site is static), stored in one `localStorage` key
(`mm:game:v1`). There are no accounts and no server.

## What the learner sees

| Feature | Where | What it does |
| --- | --- | --- |
| **Card mode** | every lesson | Splits the lesson into short cards (one heading, one idea, or one question each) with a progress bar, a time-left estimate, a big **Continue** button and keyboard shortcuts (→ / Enter / ←). A card with a question stays locked until you answer. Turn it off with **Full page**. |
| **XP + combos** | every answer | +10 XP per first-try correct answer, multiplied by your combo (×1.2 at 3 in a row, ×1.5 at 5, ×2 at 10). Floating "+XP" and a sound at the answer. |
| **Hearts** | header | 5 hearts. A wrong first try costs one, and at 0 answers earn no XP (you can still read). Hearts regrow every 20 min, come back from correct **reviews**, or can be bought with gems. Guess questions and final exams never cost hearts. |
| **Streak + freezes** | header, hub | A day counts once you earn 10 XP. Freezes (start with 1, max 2) cover missed days automatically. |
| **Levels + ranks** | header ring, hub | Quadratic level curve (`25·L·(L−1)` XP), with a rank title every 5 levels ("Curious Mind" → "Grand Latticeweaver"). |
| **Daily quests** | hub | 3 seeded quests a day that get harder as you level. Finishing all 3 gives a bonus chest. |
| **Chests** | lesson end, hub | Mystery chest with **published odds** (68% common, 24% rare, 7% epic, 1% legendary). |
| **2× boosts** | header | First lesson of the day, and coming back after 2+ days away, give 2× XP for 15 minutes. |
| **Lesson-complete screen** | lesson end | XP, accuracy, best combo, time, chest, a one-line reflection ("where will you use this?") and the next lesson. |
| **Memory review** | hub | Every single-answer question you meet becomes a spaced-repetition card scheduled with **FSRS** (`ts-fsrs`). Correct reviews refill hearts. |
| **60-second blitz** | hub | A timed sprint through your deck, with a best score to beat. |
| **Achievements** | hub | 14 tiered badges (Bronze → Diamond), 2 of them secret. |
| **Course mastery** | hub | 0–5 rank pips per course, based on the share of its lessons finished. |
| **You vs. last week** | hub | A race against your own XP at the same point last week (no fake leaderboard). |
| **Activity heatmap, recent runs, thinking journal** | hub | Your last 16 weeks, your last five lesson runs, and every reflection you wrote. |
| **Sound + haptics** | everywhere | Synthesised with ZzFX (no audio files). One-tap mute is remembered. Phones get a short vibration. |

Hub URLs: `/play` and `/es/play`.

## What came from where

I surveyed open-source gamification engines and learning games on GitHub and ported the ideas that
work without a server:

| Project | Idea taken |
| --- | --- |
| [ActiDoo/gamification-engine](https://github.com/ActiDoo/gamification-engine) | Event → rules → rewards; multi-level achievements; time-zone-correct daily evaluation |
| [fvergaracl/GAME](https://github.com/fvergaracl/GAME) | *Adaptive* scoring that pays more where effort matters most: the comeback boost, the "new course" bonus and the first-lesson-of-the-day boost |
| [gami-fied/gami.fied](https://github.com/gami-fied/gami.fied) | XP ledger with reasons, tiered and secret achievements, streaks with freezes, mystery boxes with published odds, daily challenges |
| [HKUDS/Game-Anything](https://github.com/HKUDS/Game-Anything) | Learn → play → reflect → replay loop; immediate feedback; "last five results" |
| [NationalSecurityAgency/skills-service (SkillTree)](https://github.com/NationalSecurityAgency/skills-service) | Micro-learning with per-skill mastery levels |
| [dohsimpson/HabitTrove](https://github.com/dohsimpson/HabitTrove) | Coins/gems you spend on something useful, plus a calendar heatmap |
| [rohitg00/k8sgames](https://github.com/rohitg00/k8sgames) | A timed challenge mode next to the campaign |

Libraries used (all MIT/ISC, all small):

- [`canvas-confetti`](https://github.com/catdad/canvas-confetti) for celebrations (loaded lazily, skipped for reduced motion)
- [`zzfx`](https://github.com/KilledByAPixel/ZzFX), a ~1 KB synth, for every sound effect
- [`ts-fsrs`](https://github.com/open-spaced-repetition/ts-fsrs) for the spaced-repetition schedule

The server engines (gengine, GAME, Gami.Fied) need Python or Node plus Postgres and Docker. That
doesn't fit a static Cloudflare Pages site, so their concepts were re-implemented as a small pure
TypeScript reducer instead of being embedded.

Deliberately left out: real leaderboards (they'd need accounts and a server, so we race your past
self instead), paid currencies, and anything that punishes a missed day without a way back.

## Code map

```
src/lib/game/
  types.ts        state, events, rewards
  rules.ts        all tunable numbers: XP, combo, level curve, achievements, quests, chest odds
  engine.ts       pure reducer reduce(state, event, now) → { state, rewards }  (bun test)
  engine.test.ts  rules under test
  store.ts        localStorage persistence + subscribe (multi-tab safe)
  bus.ts          reportAnswer()/emitGame(): DOM events fired by exercises
  sfx.ts, fx.ts   sounds (ZzFX) and confetti
  strings.ts      en / es-ES UI copy for the game layer
  hub-data.ts     build-time course list for the hub
src/components/react/game/
  GameRoot.tsx    mounted on every page: listens to the bus, runs the engine, shows toasts/modals
  GameHUD.tsx     header status bar
  LessonCards.tsx card mode
  PlayHub.tsx     /play dashboard
  ReviewArena.tsx review + blitz
  Chest.tsx       mystery chest
```

### Hooking a new exercise into the game

Any interactive island that asks a question should report its result once, when the learner checks:

```ts
import { reportAnswer } from '@/lib/game/bus';

reportAnswer(rootRef.current, { kind: 'myExercise', id: String(hash(question)), correct });
```

Put `data-game-exercise=""` on the root element so wrong answers can shake it. Add the export name to
`QUIZ_EXPORTS` in `LessonCards.tsx` if the card should stay locked until it's answered.
