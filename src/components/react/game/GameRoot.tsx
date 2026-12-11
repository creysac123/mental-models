import { useEffect, useRef, useState } from 'react';
import { cx } from '@/components/react/cx';
import { ANSWER_EVENT, GAME_EVENT, type AnswerDetail } from '@/lib/game/bus';
import { dispatch, getState, subscribe } from '@/lib/game/store';
import { burst, originOf } from '@/lib/game/fx';
import { buzz, play } from '@/lib/game/sfx';
import { gs, type GameStrings } from '@/lib/game/strings';
import { HEARTS_COST, rankTitle, ACHIEVEMENTS, TIER_NAMES } from '@/lib/game/rules';
import { isLessonFinished, setLessonFinished } from '@/lib/progress';
import type { GameEvent, LessonResult, Reward } from '@/lib/game/types';
import { Chest } from '@/components/react/game/Chest';

/** Context the lesson layout publishes on `[data-game-lesson]`. */
interface LessonCtx {
  topic: string;
  lesson: string;
  title: string;
  href: string;
  nextHref?: string;
  nextTitle?: string;
  courseHref?: string;
  lessons: string[];
}

function readLessonCtx(): LessonCtx | null {
  const el = document.querySelector<HTMLElement>('[data-game-lesson]');
  if (!el) return null;
  const d = el.dataset;
  let lessons: string[] = [];
  try {
    lessons = JSON.parse(d.lessons ?? '[]');
  } catch {
    lessons = [];
  }
  return {
    topic: d.topic ?? '',
    lesson: d.lesson ?? '',
    title: d.title ?? document.title,
    href: location.pathname,
    nextHref: d.nextHref || undefined,
    nextTitle: d.nextTitle || undefined,
    courseHref: d.courseHref || undefined,
    lessons,
  };
}

interface Floater {
  id: number;
  x: number;
  y: number;
  text: string;
  tone: 'xp' | 'bad' | 'gem';
}

interface Toast {
  id: number;
  icon: string;
  title: string;
  body?: string;
  tone?: 'brand' | 'good' | 'bad' | 'gold';
}

type Modal =
  | { kind: 'hearts' }
  | {
      kind: 'lesson';
      result: LessonResult;
      firstTime: boolean;
      level?: number;
      course: boolean;
      chest: boolean;
      ctx: LessonCtx | null;
    };

let seq = 0;

/**
 * The single game controller mounted on every page. It turns exercise and
 * lesson events into engine events, and turns engine rewards into sound,
 * floating +XP, toasts and modals.
 */
export function GameRoot({ lang }: { lang: string }) {
  const t = gs(lang);
  const [floaters, setFloaters] = useState<Floater[]>([]);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [modal, setModal] = useState<Modal | null>(null);
  const ctxRef = useRef<LessonCtx | null>(null);

  const addFloater = (anchor: Element | null | undefined, text: string, tone: Floater['tone']) => {
    const r = anchor?.getBoundingClientRect();
    const x = r ? r.left + r.width / 2 : window.innerWidth / 2;
    const y = r ? Math.max(80, r.top + Math.min(r.height, 120) / 2) : window.innerHeight / 2;
    const f = { id: ++seq, x, y, text, tone };
    setFloaters((fs) => [...fs, f]);
    window.setTimeout(() => setFloaters((fs) => fs.filter((v) => v.id !== f.id)), 1200);
  };

  // At most two toasts on screen; the rest wait their turn, so a burst (a match
  // ending with three achievements and a level-up) pops one after another
  // instead of covering the page.
  const toastQueue = useRef<{ item: Toast; ms: number }[]>([]);
  const toastsShown = useRef(0);
  const pumpToasts = () => {
    while (toastsShown.current < 2 && toastQueue.current.length) {
      const { item, ms } = toastQueue.current.shift()!;
      toastsShown.current += 1;
      setToasts((ts) => [...ts, item]);
      window.setTimeout(() => {
        toastsShown.current -= 1;
        setToasts((ts) => ts.filter((v) => v.id !== item.id));
        pumpToasts();
      }, ms);
    }
  };
  const addToast = (toast: Omit<Toast, 'id'>, ms = 3200) => {
    toastQueue.current.push({ item: { ...toast, id: ++seq }, ms });
    if (toastQueue.current.length > 6) toastQueue.current.splice(0, toastQueue.current.length - 6);
    pumpToasts();
  };

  useEffect(() => {
    const ctx = readLessonCtx();
    ctxRef.current = ctx;

    const present = (rewards: Reward[], anchor?: Element | null) => {
      if (!rewards.length) return;
      const xp = rewards.filter((r) => r.type === 'xp').reduce((a, r) => a + (r.type === 'xp' ? r.amount : 0), 0);
      const lessonDone = rewards.find((r): r is Extract<Reward, { type: 'lessonDone' }> => r.type === 'lessonDone');
      const level = rewards.filter((r) => r.type === 'level').pop() as Extract<Reward, { type: 'level' }> | undefined;

      if (xp > 0 && !lessonDone) {
        const boosted = rewards.some((r) => r.type === 'xp' && r.boosted);
        addFloater(anchor, `+${xp} XP${boosted ? ' ×2' : ''}`, 'xp');
      }

      for (const r of rewards) {
        switch (r.type) {
          case 'combo':
            play('combo', Math.min(2, 1 + (r.combo - 3) * 0.08));
            if (r.combo === 5 || r.combo === 10 || r.combo % 10 === 0) {
              addToast({ icon: '⚡', title: t.combo(r.combo), tone: 'gold' }, 1800);
              burst('small', originOf(anchor ?? null));
            }
            break;
          case 'comboBreak':
            addToast({ icon: '💨', title: t.comboLost(r.combo), tone: 'bad' }, 1800);
            break;
          case 'heartLost':
            addFloater(anchor, '−1 ❤️', 'bad');
            break;
          case 'outOfHearts':
            setModal((m) => m ?? { kind: 'hearts' });
            break;
          case 'heartGained':
            play('heart');
            break;
          case 'achievement': {
            const name = t.ach[r.id]?.[0] ?? r.id;
            const icon = ACHIEVEMENTS.find((a) => a.id === r.id)?.icon ?? '🏅';
            addToast({ icon, title: t.achievement, body: `${name} · ${TIER_NAMES[lang === 'es' ? 'es' : 'en'][r.tier - 1]}`, tone: 'gold' }, 4200);
            play('fanfare');
            break;
          }
          case 'quest':
            addToast({ icon: '✅', title: t.questDone, body: questLabel(t, r.id, getState().quests.items.find((q) => q.id === r.id)?.target ?? 0), tone: 'good' });
            play('coin');
            break;
          case 'questsAll':
            addToast({ icon: '🎁', title: t.allQuests, tone: 'gold' }, 4200);
            burst('side');
            break;
          case 'streak':
            if (r.frozen > 0) addToast({ icon: '🧊', title: t.streakFrozen(r.days), tone: 'brand' }, 5000);
            else addToast({ icon: '🔥', title: t.streakUp(r.days), tone: 'brand' }, 3200);
            break;
          case 'streakLost':
            if (r.days > 1) addToast({ icon: '🥶', title: t.streakLost(r.days), tone: 'bad' }, 5000);
            break;
          case 'dailyGoal':
            addToast({ icon: '🎯', title: t.dailyGoal, body: '+10 💎', tone: 'good' });
            burst('side');
            break;
          case 'boost':
            addToast({ icon: '🚀', title: r.reason === 'comeback' ? t.boostComeback : t.boostFirst, tone: 'gold' }, 4500);
            break;
          case 'chestEarned':
            if (!lessonDone) addToast({ icon: '🎁', title: t.chestEarned, tone: 'gold' });
            break;
          case 'chest':
            play('chest');
            if (r.rarity === 'epic' || r.rarity === 'legendary') burst('big');
            else burst('small', originOf(anchor ?? null));
            break;
          default:
            break;
        }
      }

      if (lessonDone) {
        play('fanfare');
        burst('big');
        const course = rewards.some((r) => r.type === 'courseDone');
        setModal({
          kind: 'lesson',
          result: lessonDone.result,
          firstTime: lessonDone.firstTime,
          level: level?.level,
          course,
          chest: getState().chests > 0,
          ctx: ctxRef.current,
        });
      } else if (level) {
        // Celebrate without interrupting the flow of a lesson or exam.
        play('level');
        burst('big');
        addToast(
          { icon: '⬆️', title: `${t.levelUp} ${level.level}`, body: `${rankTitle(level.level, lang === 'es' ? 'es' : 'en')} · +${5 * level.level} 💎`, tone: 'gold' },
          4500,
        );
      }
    };

    const unsub = subscribe((_s, rewards, anchor) => present(rewards, anchor));

    // Page open: regen hearts, check streaks, roll quests.
    // Skip onboarding for automation (OG screenshots, crawlers) so it never covers the page.
    if (getState().lastSeen === 0 && !navigator.webdriver) addToast({ icon: '🎮', title: t.welcomeTitle, body: t.welcomeBody, tone: 'brand' }, 7000);
    dispatch({ type: 'visit' });
    if (ctx?.topic && ctx.lesson) dispatch({ type: 'lessonStart', key: `${ctx.topic}/${ctx.lesson}` });

    const onAnswer = (e: Event) => {
      const d = (e as CustomEvent<AnswerDetail>).detail;
      if (!d) return;
      const c = ctxRef.current;
      const topic = c?.topic || 'page';
      const lessonSlug = c?.lesson || location.pathname;
      const target = e.target instanceof Element ? e.target : null;
      const event: GameEvent = {
        type: 'answer',
        key: `${topic}/${lessonSlug}#${d.kind}:${d.id}`,
        correct: d.correct,
        pretest: d.pretest,
        kind: d.kind,
        topic,
        lesson: lessonSlug,
        // Single-answer MCQs become spaced-repetition cards.
        review:
          d.mcq && c && d.mcq.correct.length === 1
            ? { ...d.mcq, topic, lesson: lessonSlug, href: location.pathname }
            : undefined,
      };
      const before = getState();
      const firstTry = before.answered[event.key] === undefined;
      if (d.correct) {
        play('correct', firstTry ? 1 + Math.min(0.6, before.combo * 0.05) : 1);
        buzz(15);
      } else {
        play('wrong');
        buzz([30, 40, 30]);
        if (target) {
          const box = target.closest('[data-game-exercise]') ?? target;
          box.classList.remove('game-shake');
          void (box as HTMLElement).offsetWidth;
          box.classList.add('game-shake');
        }
      }
      dispatch(event, target);
    };

    const onGame = (e: Event) => {
      const d = (e as CustomEvent<Record<string, unknown>>).detail;
      const target = e.target instanceof Element ? e.target : null;
      const c = ctxRef.current;
      if (!d || typeof d.type !== 'string') return;
      switch (d.type) {
        case 'lessonComplete': {
          if (!c?.topic) return;
          const finished = c.lessons.filter((l) => isLessonFinished(c.topic, l));
          dispatch(
            {
              type: 'lessonComplete',
              topic: c.topic,
              lesson: c.lesson,
              title: c.title,
              href: c.href,
              courseLessons: c.lessons,
              finishedLessons: finished,
            },
            target,
          );
          break;
        }
        case 'exam':
          if (!c?.topic) return;
          dispatch({ type: 'exam', topic: c.topic, score: Number(d.score), total: Number(d.total), passed: Boolean(d.passed) }, target);
          if (d.passed) {
            // Passing the final exam completes its lesson (and maybe the course).
            setLessonFinished(c.topic, c.lesson, true);
            const finished = c.lessons.filter((l) => isLessonFinished(c.topic, l));
            dispatch(
              { type: 'lessonComplete', topic: c.topic, lesson: c.lesson, title: c.title, href: c.href, courseLessons: c.lessons, finishedLessons: finished },
              target,
            );
          }
          break;
        case 'card':
          play('card');
          dispatch({ type: 'card', key: String(d.key) }, target);
          break;
        default:
          break;
      }
    };

    window.addEventListener(ANSWER_EVENT, onAnswer);
    window.addEventListener(GAME_EVENT, onGame);
    return () => {
      unsub();
      window.removeEventListener(ANSWER_EVENT, onAnswer);
      window.removeEventListener(GAME_EVENT, onGame);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const hubHref = lang === 'es' ? '/es/play' : '/play';

  return (
    <>
      {/* Floating +XP / −1 heart */}
      <div aria-hidden className="pointer-events-none fixed inset-0 z-[150]">
        {floaters.map((f) => (
          <span
            key={f.id}
            className={cx(
              'game-float absolute whitespace-nowrap rounded-pill px-3 py-1 font-display text-sm font-bold shadow-lg',
              f.tone === 'xp' && 'bg-brand-600 text-white',
              f.tone === 'bad' && 'bg-[color:var(--color-danger)] text-white',
              f.tone === 'gem' && 'bg-sky-600 text-white',
            )}
            style={{ left: f.x, top: f.y }}
          >
            {f.text}
          </span>
        ))}
      </div>

      {/* Toasts */}
      <div className="game-toasts pointer-events-none fixed inset-x-0 top-20 z-[160] flex flex-col items-center gap-2 px-4 sm:top-24" aria-live="polite">
        {toasts.map((to) => (
          <div
            key={to.id}
            className={cx(
              'game-pop pointer-events-auto flex max-w-md items-center gap-3 rounded-2xl px-4 py-3 shadow-xl ring-1',
              to.tone === 'gold' && 'bg-amber-50 ring-amber-300',
              to.tone === 'good' && 'bg-emerald-50 ring-emerald-300',
              to.tone === 'bad' && 'bg-rose-50 ring-rose-200',
              (!to.tone || to.tone === 'brand') && 'bg-surface ring-brand-200',
            )}
          >
            <span className="text-2xl" aria-hidden>
              {to.icon}
            </span>
            <div className="min-w-0">
              <p className="font-display text-sm font-bold text-ink-900">{to.title}</p>
              {to.body && <p className="text-sm text-ink-600">{to.body}</p>}
            </div>
          </div>
        ))}
      </div>

      {modal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[170] flex items-end justify-center bg-ink-900/50 p-0 backdrop-blur-sm sm:items-center sm:p-6"
          onClick={(e) => {
            if (e.target === e.currentTarget && modal.kind !== 'lesson') setModal(null);
          }}
        >
          <div className="game-pop max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-surface p-6 shadow-2xl sm:rounded-3xl sm:p-8">
            {modal.kind === 'hearts' && <OutOfHearts t={t} hubHref={hubHref} onClose={() => setModal(null)} />}
            {modal.kind === 'lesson' && <LessonDone t={t} lang={lang} m={modal} hubHref={hubHref} onClose={() => setModal(null)} />}
          </div>
        </div>
      )}
    </>
  );
}

function questLabel(t: GameStrings, id: string, target: number): string {
  const fn = (t.quest as Record<string, (n: number) => string>)[id];
  return fn ? fn(target) : id;
}

function OutOfHearts({ t, hubHref, onClose }: { t: GameStrings; hubHref: string; onClose: () => void }) {
  const canBuy = getState().gems >= HEARTS_COST;
  return (
    <div className="flex flex-col items-center gap-4 text-center">
      <p className="text-5xl" aria-hidden>
        💔
      </p>
      <h2 className="font-display text-2xl font-bold text-ink-900">{t.outOfHearts}</h2>
      <p className="text-ink-600">{t.outOfHeartsBody}</p>
      <div className="flex w-full flex-col gap-2">
        <a href={`${hubHref}#review`} className="brutal-btn bg-brand-600 px-6 py-3 text-center text-white hover:bg-brand-700">
          {t.reviewToRefill}
        </a>
        {canBuy && (
          <button
            type="button"
            onClick={() => {
              dispatch({ type: 'buyHearts' });
              onClose();
            }}
            className="brutal-btn bg-sky-50 px-6 py-3 text-sky-900 hover:bg-sky-100"
          >
            {t.refillWithGems(HEARTS_COST)}
          </button>
        )}
        <button type="button" onClick={onClose} className="brutal-btn bg-surface px-6 py-3 text-ink-700 hover:bg-ink-100">
          {t.keepReading}
        </button>
      </div>
    </div>
  );
}

function fmtTime(s: number): string {
  const m = Math.floor(s / 60);
  const r = s % 60;
  return m > 0 ? `${m}:${String(r).padStart(2, '0')}` : `${r}s`;
}

function LessonDone({
  t,
  lang,
  m,
  hubHref,
  onClose,
}: {
  t: GameStrings;
  lang: string;
  m: Extract<Modal, { kind: 'lesson' }>;
  hubHref: string;
  onClose: () => void;
}) {
  const [text, setText] = useState('');
  const [saved, setSaved] = useState(false);
  const { result } = m;
  const stats = [
    { label: t.xpEarned, value: `${result.xp}`, icon: '⚡' },
    { label: t.accuracy, value: `${result.accuracy}%`, icon: '🎯' },
    { label: t.bestCombo, value: `×${result.bestCombo}`, icon: '🔗' },
    { label: t.time, value: fmtTime(result.seconds), icon: '⏱️' },
  ];
  const save = () => {
    const c = m.ctx;
    if (!c || text.trim().length < 3) return;
    dispatch({ type: 'reflect', topic: c.topic, lesson: c.lesson, title: c.title, text });
    setSaved(true);
  };
  return (
    <div className="flex flex-col gap-5">
      <div className="text-center">
        <p className="text-5xl" aria-hidden>
          {m.course ? '🏛️' : '🏆'}
        </p>
        <h2 className="mt-2 font-display text-2xl font-bold text-ink-900">
          {m.course ? t.courseDone : m.firstTime ? t.lessonDone : t.lessonReplay}
        </h2>
        <p className="mt-1 text-sm text-ink-600">{result.title}</p>
        {m.level && (
          <p className="game-pop mt-3 inline-flex items-center gap-2 rounded-pill bg-brand-100 px-3 py-1 font-display text-sm font-bold text-brand-800">
            ⬆️ {t.levelUp} {m.level} · {rankTitle(m.level, lang === 'es' ? 'es' : 'en')}
          </p>
        )}
      </div>

      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {stats.map((s, i) => (
          <div key={s.label} className="game-pop rounded-2xl bg-surface-sunken p-3 text-center" style={{ animationDelay: `${120 * i}ms` }}>
            <dt className="text-xs text-ink-500">
              <span aria-hidden>{s.icon}</span> {s.label}
            </dt>
            <dd className="mt-1 font-display text-xl font-bold tabular-nums text-ink-900">{s.value}</dd>
          </div>
        ))}
      </dl>

      {m.chest && <Chest lang={lang} className="rounded-2xl bg-brand-50 p-4" />}

      {m.firstTime && (
        <a
          href={hubHref}
          className="game-pop flex items-center gap-3 rounded-2xl bg-ink-900 p-4 text-left text-slate-100 transition-colors hover:bg-ink-800"
        >
          <span className="text-3xl" aria-hidden>
            ⚔️
          </span>
          <span className="min-w-0 flex-1 text-sm leading-snug">{t.weaponUp}</span>
          <span className="shrink-0 rounded-pill bg-amber-400 px-3 py-1.5 font-display text-sm font-bold uppercase text-ink-900">{t.dropIn} →</span>
        </a>
      )}

      <div className="rounded-2xl bg-surface-sunken p-4">
        <p className="font-display text-sm font-bold text-ink-900">✍️ {t.reflectTitle}</p>
        <p className="mt-1 text-sm text-ink-600">{t.reflectPrompt}</p>
        {saved ? (
          <p className="mt-3 text-sm font-semibold text-[color:var(--color-success)]">✓ {t.reflectSaved}</p>
        ) : (
          <div className="mt-3 flex flex-col gap-2">
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={2}
              maxLength={600}
              placeholder={t.reflectPlaceholder}
              className="w-full resize-none rounded-xl border border-edge-strong bg-surface p-3 text-sm text-ink-800 focus:outline-none focus:ring-2 focus:ring-brand-500"
            />
            <button
              type="button"
              onClick={save}
              disabled={text.trim().length < 3}
              className="brutal-btn self-end bg-ink-800 px-4 py-2 text-sm text-white hover:bg-ink-900 disabled:opacity-40"
            >
              {t.reflectSave}
            </button>
          </div>
        )}
      </div>

      <div className="flex flex-col gap-2">
        {m.ctx?.nextHref ? (
          <a href={m.ctx.nextHref} className="brutal-btn bg-brand-600 px-6 py-3 text-center text-white hover:bg-brand-700">
            {t.nextLesson} →{m.ctx.nextTitle ? <span className="block text-xs font-normal opacity-90">{m.ctx.nextTitle}</span> : null}
          </a>
        ) : (
          <a href={hubHref} className="brutal-btn bg-brand-600 px-6 py-3 text-center text-white hover:bg-brand-700">
            {t.hub} →
          </a>
        )}
        <div className="grid grid-cols-2 gap-2">
          {m.ctx?.courseHref && (
            <a href={m.ctx.courseHref} className="brutal-btn bg-surface px-4 py-2.5 text-center text-sm text-ink-700 hover:bg-ink-100">
              {t.backToCourse}
            </a>
          )}
          <button type="button" onClick={onClose} className="brutal-btn bg-surface px-4 py-2.5 text-sm text-ink-700 hover:bg-ink-100">
            {t.close}
          </button>
        </div>
      </div>
    </div>
  );
}

export default GameRoot;
