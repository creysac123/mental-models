# 🎮 Gamification layer

The site plays like a game. It's built for people who struggle to focus on long pages: one idea per
screen, instant feedback on every answer, and a reason to come back tomorrow.

There are two layers:

1. **Last Mind Standing** at `/play`: a battle-royale quiz game where every course is a weapon and
   every shot is a question from the lessons. This is the hook.
2. **The learning layer** on every lesson: card mode, XP, hearts, streaks, quests, chests and spaced
   review. Everything a match earns flows into it, and studying a course upgrades its weapon in the game.

Everything runs **in the browser** (the site is static). The learning layer is stored in one
`localStorage` key (`mm:game:v1`), the game profile in another (`mm:royale:v1`). There are no accounts
and no server.

## Last Mind Standing

An original game in the battle-royale genre (it borrows the genre's mechanics, not any existing game's
names, art or story). 100 minds parachute onto **the Lattice**, an island whose 8 regions are
disciplines. Your weapons are mental models, and you fire by answering questions taken from the
lessons. **The Noise** closes in around **the Signal**, and the last mind standing wins.

| Moment | Mechanic | Why it hooks | What it teaches |
| --- | --- | --- | --- |
| Lobby | Rank (Bronze → Polymath, 3 divisions each), monthly **Mind Pass** (30 tiers), daily missions, first-win bonus, revenge banner | A reason to press Play, and one more match | Missions include lessons, not only matches |
| Queue → drop | Lobby fills, the plane crosses the map, and you pick a region marked **hot / warm / quiet** | Choice + risk before the first question | Regions are disciplines: dropping into Bias Bayou means psychology questions |
| Loot | Crates hold weapons (= courses) in 4 rarities, vests, helmets, bandages, medkits, focus | Variable rewards and the "new model!" moment | Each weapon shows its model's tagline; weapons you haven't met yet are flagged NEW |
| Moves | Each turn: **Hunt** a named enemy, **Search** a building, contest a **supply drop**, or **Rotate** into the Signal | Short, tense decisions with visible risk/loot pips | — |
| Fight | Attack = a question from *your* weapon's course. Defend = a question from *the enemy's* course. Answer inside the gold part of the shot clock for a **headshot** (×1.85). Run out of time and they headshot you. | Hit markers, damage numbers, kill feed, screen shake, heartbeat at low HP | Retrieval practice under time pressure; the right answer is shown with the lesson's explanation after every miss |
| Knocked | One **second wind** per match: answer a question to get back up | A last-chance moment instead of a flat loss | One more retrieval |
| Circles | 5 circles (Rapid: 3) that shrink and hurt more each phase; final circle = 1v1s against the last survivors and a champion | Rising stakes and a clear ending in ~7 min (Rapid ~4) | Later circles draw more final-exam questions |
| Death | Death recap: who, with which model, **the exact question, your answer, the right answer, the explanation and a link to the lesson**. Your killer becomes your **nemesis** and drops into your next lobby with the same question. | "I know how to beat them now" | The question you missed comes back, and every miss joins your spaced-review deck |
| Results | Placement, kills, accuracy, headshots, RP breakdown, XP into the learning layer, new models discovered, every missed question with its explanation | Progress you can see after every match | A short review of the whole match |

**Studying makes you stronger.** Every lesson you finish in a course adds damage to that weapon (up
to +28 for the whole course). A third of the lessons unlocks a scope (+2 s on the shot clock), two thirds an
extended mag (+8 damage), and passing the final exam gives the gold skin (+10 damage and a wider headshot
window). The Arsenal tab shows every model, its upgrades and the next lesson to study. Finishing a lesson
for the first time also shows a "your weapon got stronger, drop in" card on the lesson-complete screen.

**Difficulty adapts.** Bot accuracy rises with your rank tier, goes easy in your first 3 matches and
after 3 losses in a row, and gets tougher after 3 wins in a row. Tuned with a simulator on top of the
engine: a player who answers ~60% correctly wins about 1 in 4 Rapid matches and about 1 in 10 Royale
matches; at ~75% they win most Rapid matches and close to half of Royale ones.

**Kind by design.** The Noise and the shot clock pause while you read loot and explanations. Esc (or ⏸)
pauses the match and hides the question, and switching tabs pauses it automatically. Leaving a match
counts as an elimination at your current place. A question that makes no sense without its lesson can be
swapped for another one (3 times per match), and it won't come back.

The bots are named after biases and fallacies ("SunkCostSam", "HindsightHal"). The question bank
is built at build time from the `<MCQ>`, `<Quiz>` and `<FinalExam>` components in every lesson
(~4,700 single-answer questions per language) and served per region as `/game/bank/{lang}/{region}.json`,
so a match only waits for the region you drop into. Questions that point at something on the lesson page
("the table above", "card C", "What follows?"), and number answers to a question that gives no numbers
(the data is in the lesson's worked example), are left out by `context-filter.ts` (about one in six);
the Spanish bank reuses the English verdict for the same question.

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

The progress hub (quests, chests, achievements, mastery, journal) now lives in the **Career** tab of
`/play`, and memory review + blitz in the **Train** tab (`/es/play` in Spanish).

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
src/lib/royale/   Last Mind Standing
  config.ts       every tunable number: modes, circles, damage, armour, loot odds, ranks, pass rewards, map
  match.ts        pure match engine step(state, action, ctx) → { state, fx }  (bun test: match.test.ts)
  profile.ts      rank, RP, season pass, nemesis, history (localStorage `mm:royale:v1`)
  bank-build.ts   build time: lesson MDX → question bank (no eval; reads the JSX props as data)
  bank.ts         client: loads /game/bank/{lang}/{region}.json on demand
  context-filter.ts  build time: drops questions that only make sense next to their lesson
  topics.ts       build time: courses → weapons (region from tags, class from difficulty)
  names.ts        bot names (biases and fallacies)
  strings.ts      en / es-ES copy
src/pages/game/bank/[lang]/[region].json.ts   static question-bank endpoints
src/components/PlayPage.astro                 /play and /es/play
src/components/react/royale/
  RoyaleApp.tsx   lobby, tabs, match → results flow, bridge into the learning layer
  Match.tsx       queue, drop, HUD, moves, fights, loot, pause
  Results.tsx     placement, RP, death recap, lessons from the fight
  Panels.tsx      Arsenal, Mind Pass, Career, Train
  MapView.tsx     the island (SVG, Voronoi regions, the Noise and the Signal)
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
