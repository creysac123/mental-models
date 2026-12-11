/**
 * Last Mind Standing — one match, from matchmaking to the last circle.
 *
 * The rules live in `@/lib/royale/match` (pure); this component only renders
 * the state, runs the clock, and turns effects into sound, haptics and
 * screen feedback.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { HEAL, MODES, RARITY_COLOR, REGIONS, REGION_BY_ID } from '@/lib/royale/config';
import {
  aliveBots,
  createMatch,
  heatClass,
  noiseCircle,
  phaseDef,
  phaseLeft,
  step,
  weaponPower,
  type Mastery,
  type MatchCtx,
} from '@/lib/royale/match';
import { bankFor, loadRegion, wordCount } from '@/lib/royale/bank';
import { rs } from '@/lib/royale/strings';
import { buzz, play } from '@/lib/game/sfx';
import { burst, reducedMotion } from '@/lib/game/fx';
import { MapView } from '@/components/react/royale/MapView';
import { Bar, Pips, WeaponCard, cls, fmtTime, hpColor } from '@/components/react/royale/ui';
import type {
  Action,
  Enemy,
  Exchange,
  Fx,
  ItemKind,
  LootItem,
  MatchState,
  ModeId,
  Move,
  Profile,
  RegionId,
  TopicMeta,
} from '@/lib/royale/types';

export interface MatchProps {
  lang: string;
  mode: ModeId;
  topics: Record<string, TopicMeta>;
  regionTopics: Record<RegionId, string[]>;
  mastery: (slug: string) => Mastery;
  callsign: string;
  pressure: number;
  nemesis: Profile['nemesis'];
  recent: Set<string>;
  /** Models discovered in earlier matches (to flag new ones). */
  known: Record<string, 1>;
  onEnd: (s: MatchState, seconds: number) => void;
  onQuit: () => void;
  /** The player swapped this question out as unclear. */
  onFlag: (key: string) => void;
}

type Screen = 'queue' | 'drop' | 'chute' | 'play';

interface Floater {
  id: number;
  text: string;
  color: string;
  big?: boolean;
}

const ITEM_ICON: Record<ItemKind, string> = { bandage: '🩹', medkit: '💉', focus: '⚡' };
const HEAT_COLOR = { hot: '#fb7185', warm: '#fbbf24', quiet: '#7dd3fc' } as const;

let fxSeq = 0;

export function Match(props: MatchProps) {
  const { lang, mode, topics, regionTopics, mastery, callsign, pressure, nemesis, recent, known, onEnd, onQuit, onFlag } = props;
  const t = rs(lang);
  const ctx = useMemo<MatchCtx>(
    () => ({ bank: bankFor(lang), topics, regionTopics, mastery, rand: Math.random, recent }),
    [lang, topics, regionTopics, mastery, recent],
  );
  const [s, setS] = useState<MatchState>(() =>
    createMatch({ mode, callsign, lang, pressure, nemesis, seed: Date.now() & 0xffffffff }, ctx),
  );
  const sRef = useRef(s);
  const [screen, setScreen] = useState<Screen>('queue');
  const [, setLoaded] = useState(0);

  // Effects state
  const [floaters, setFloaters] = useState<(Floater & { at: 'enemy' | 'you' })[]>([]);
  const [hitKey, setHitKey] = useState(0);
  const [hitHead, setHitHead] = useState(false);
  const [hurtKey, setHurtKey] = useState(0);
  const [noiseKey, setNoiseKey] = useState(0);
  const [shake, setShake] = useState(false);
  const [banner, setBanner] = useState<{ id: number; text: string; tone: string } | null>(null);
  const [elim, setElim] = useState<{ id: number; name: string; head: boolean } | null>(null);
  const [toast, setToast] = useState<{ id: number; text: string } | null>(null);
  const [bigMap, setBigMap] = useState(false);
  const [paused, setPaused] = useState(false);
  const pausedRef = useRef(false);
  pausedRef.current = paused;
  const startedAt = useRef(0);
  const ended = useRef(false);
  const feedSeen = useRef(new Map<number, number>());
  const tickSecond = useRef(-1);

  // Stream the question bank in while you queue (cached after the first match).
  useEffect(() => {
    let alive = true;
    for (const r of REGIONS) loadRegion(lang, r.id).then(() => alive && setLoaded((n) => n + 1));
    return () => {
      alive = false;
    };
  }, [lang]);

  const flash = useCallback((fx: Fx[]) => {
    const motion = !reducedMotion();
    for (const f of fx) {
      switch (f.type) {
        case 'hit': {
          play('shot');
          play(f.head ? 'headshot' : 'hitmarker');
          buzz(f.head ? [15, 20, 25] : 12);
          setHitKey((k) => k + 1);
          setHitHead(f.head);
          const id = ++fxSeq;
          setFloaters((l) => [...l, { id, at: 'enemy', text: `${f.head ? '✦ ' : ''}-${f.dmg}`, color: f.head ? '#fde047' : '#f8fafc', big: f.head }]);
          setTimeout(() => setFloaters((l) => l.filter((x) => x.id !== id)), 1100);
          break;
        }
        case 'hurt': {
          play('hurt');
          buzz([40, 30, 40]);
          setHurtKey((k) => k + 1);
          if (motion) {
            setShake(true);
            setTimeout(() => setShake(false), 360);
          }
          const id = ++fxSeq;
          setFloaters((l) => [...l, { id, at: 'you', text: `-${f.dmg}`, color: '#f87171', big: f.crit }]);
          setTimeout(() => setFloaters((l) => l.filter((x) => x.id !== id)), 1100);
          break;
        }
        case 'kill':
          play('kill');
          buzz([20, 40, 80]);
          setElim({ id: ++fxSeq, name: f.name, head: f.head });
          break;
        case 'loot':
          play(f.rarity === 'legendary' || f.rarity === 'epic' ? 'legendary' : 'loot');
          break;
        case 'equip':
          play('equip');
          break;
        case 'phase':
          play('siren');
          setBanner({ id: ++fxSeq, text: t.bannerPhase(f.phase + 1), tone: '#c084fc' });
          break;
        case 'airdrop':
          play('plane');
          setTimeout(() => setBanner({ id: ++fxSeq, text: t.bannerAirdrop, tone: '#fb7185' }), 1400);
          break;
        case 'final':
          play('siren', 0.8);
          setBanner({ id: ++fxSeq, text: t.bannerFinal, tone: '#fbbf24' });
          break;
        case 'noise':
          play('hurt', 0.7);
          buzz([60, 40, 60]);
          setNoiseKey((k) => k + 1);
          setBanner({ id: ++fxSeq, text: t.bannerNoise(f.dmg), tone: '#c084fc' });
          break;
        case 'knocked':
          play('knocked');
          buzz([100, 50, 100]);
          break;
        case 'revived':
          play('heal');
          setToast({ id: ++fxSeq, text: t.backUp });
          break;
        case 'heal':
          play('heal');
          break;
        case 'third':
          play('siren', 1.3);
          break;
        case 'discover': {
          const m = topics[f.topic];
          if (m) setToast({ id: ++fxSeq, text: `${t.newModel}: ${m.icon} ${m.short}` });
          break;
        }
        case 'timeout':
          buzz([80]);
          break;
        case 'land':
          play('whoosh');
          break;
        case 'dead':
          play('defeat');
          buzz([200]);
          break;
        case 'win':
          play('fanfare');
          setTimeout(() => play('level'), 450);
          burst('big');
          setTimeout(() => burst('side'), 700);
          break;
      }
    }
  }, [t, topics]);

  const act = useCallback(
    (a: Action) => {
      const { s: next, fx } = step(sRef.current, a, ctx);
      if (next !== sRef.current) {
        sRef.current = next;
        setS(next);
      }
      if (fx.length) flash(fx);
    },
    [ctx, flash],
  );
  const onAnswer = useCallback((pick: number) => act({ a: 'answer', pick }), [act]);
  const onNext = useCallback(() => act({ a: 'next' }), [act]);
  const onSkip = useCallback(() => {
    const cur = sRef.current.stage;
    if ((cur.k !== 'fight' && cur.k !== 'knocked') || cur.ex.result || sRef.current.skips <= 0) return;
    const q = ctx.bank.qs[cur.ex.qi];
    if (q) onFlag(q.key);
    play('whoosh');
    act({ a: 'skip' });
  }, [act, ctx, onFlag]);
  const onEndRef = useRef(onEnd);
  onEndRef.current = onEnd;

  // The clock: runs only while playing and the tab is visible.
  useEffect(() => {
    if (screen !== 'play') return;
    let last = performance.now();
    const id = window.setInterval(() => {
      const now = performance.now();
      const dt = now - last;
      last = now;
      if (document.hidden || pausedRef.current || sRef.current.stage.k === 'over') return;
      act({ a: 'tick', dt });
      const st = sRef.current.stage;
      if ((st.k === 'fight' || st.k === 'knocked') && !st.ex.result) {
        const left = st.ex.startT + st.ex.clock - sRef.current.t;
        const sec = Math.ceil(left / 1000);
        if (left < 3200 && sec !== tickSecond.current) {
          tickSecond.current = sec;
          play('tick', sec <= 1 ? 1.5 : 1);
        }
      }
    }, 200);
    return () => window.clearInterval(id);
  }, [screen, act]);

  // Switching tabs mid-match opens the pause menu, so coming back never drops you into a live shot clock.
  useEffect(() => {
    if (screen !== 'play') return;
    const onVis = () => {
      const cur = sRef.current.stage;
      const running = cur.k === 'choose' || ((cur.k === 'fight' || cur.k === 'knocked') && !cur.ex.result);
      if (document.hidden && running) setPaused(true);
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [screen]);

  // Heartbeat under 30 HP.
  const lowHp = screen === 'play' && !paused && s.hp > 0 && s.hp < 30 && s.stage.k !== 'over';
  useEffect(() => {
    if (!lowHp) return;
    const id = window.setInterval(() => play('heartbeat'), 1150);
    return () => window.clearInterval(id);
  }, [lowHp]);

  // Correct answers flow on by themselves; wrong ones wait for you (the Noise is paused).
  const st = s.stage;
  const result = st.k === 'fight' || st.k === 'knocked' ? st.ex.result : undefined;
  const autoKey =
    result?.correct && (st.k === 'fight' || st.k === 'knocked') ? `${st.ex.qi}-${st.ex.startT}-${result.killed ? 'k' : 'h'}-${st.k}` : null;
  useEffect(() => {
    if (!autoKey) return;
    const ms = autoKey.includes('-k-') ? 1250 : autoKey.endsWith('knocked') ? 1300 : 850;
    const id = window.setTimeout(() => act({ a: 'next' }), ms);
    return () => window.clearTimeout(id);
  }, [autoKey, act]);

  // End of match: hold the moment, then hand over to the results screen.
  const isOver = st.k === 'over';
  const won = st.k === 'over' && st.won;
  useEffect(() => {
    if (!isOver || ended.current) return;
    ended.current = true;
    const seconds = (performance.now() - startedAt.current) / 1000;
    window.setTimeout(() => onEndRef.current(sRef.current, seconds), won ? 3200 : 2600);
  }, [isOver, won]);

  // Keyboard: 1-4 / A-D to answer or pick, Enter to continue.
  useEffect(() => {
    if (screen !== 'play') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const cur = sRef.current.stage;
      const k = e.key.toLowerCase();
      if (cur.k === 'over') return;
      if (k === 'escape' || k === 'p') {
        e.preventDefault();
        setPaused((p) => !p);
        return;
      }
      if (pausedRef.current) {
        if (k === 'enter' || k === ' ') {
          e.preventDefault();
          setPaused(false);
        }
        return;
      }
      const n = '1234'.indexOf(k) >= 0 ? '1234'.indexOf(k) : 'abcd'.indexOf(k);
      if ((cur.k === 'fight' || cur.k === 'knocked') && !cur.ex.result && n >= 0 && n < cur.ex.order.length) {
        e.preventDefault();
        act({ a: 'answer', pick: cur.ex.order[n] });
      } else if (cur.k === 'choose' && n >= 0 && n < cur.moves.length) {
        e.preventDefault();
        act({ a: 'move', i: n });
      } else if (k === 'enter' || k === ' ') {
        if ((cur.k === 'fight' || cur.k === 'knocked') && cur.ex.result) {
          e.preventDefault();
          act({ a: 'next' });
        } else if (cur.k === 'loot') {
          e.preventDefault();
          act({ a: 'lootDone' });
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [screen, act]);

  if (screen === 'queue') return <Queue lang={lang} mode={mode} bots={s.bots.map((b) => b.name)} onReady={() => setScreen('drop')} onQuit={onQuit} />;
  if (screen === 'drop' || screen === 'chute')
    return (
      <Drop
        lang={lang}
        s={s}
        ctx={ctx}
        chute={screen === 'chute'}
        onJump={(r) => {
          setScreen('chute');
          play('whoosh');
          window.setTimeout(() => {
            startedAt.current = performance.now();
            act({ a: 'land', region: r });
            setScreen('play');
          }, 1500);
        }}
        onQuit={onQuit}
      />
    );

  const now = performance.now();
  for (const line of s.feed) if (!feedSeen.current.has(line.id)) feedSeen.current.set(line.id, now);
  const feed = s.feed.filter((l) => now - (feedSeen.current.get(l.id) ?? now) < 6000).slice(-5);
  const signal = s.final ? s.zones[s.zones.length - 1] : s.zones[s.phase];

  return (
    <div className={cls('lms-scan relative flex h-full flex-col overflow-hidden', shake && 'lms-shake')}>
      {/* Top HUD */}
      <div className="relative z-20 flex items-start gap-2 p-2 sm:p-3">
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <div className="flex items-stretch gap-1.5">
            {st.k !== 'over' && (
              <button
                type="button"
                onClick={() => setPaused(true)}
                className="lms-panel grid w-9 shrink-0 place-items-center rounded-lg text-sm text-slate-300 hover:text-white"
                aria-label={t.pause}
                title={`${t.pause} (Esc)`}
              >
                ⏸
              </button>
            )}
            <div className="min-w-0 flex-1">
              <TopBar s={s} lang={lang} />
            </div>
          </div>
          <Feed lines={feed} lang={lang} topics={topics} me={callsign} />
        </div>
        <button
          type="button"
          onClick={() => setBigMap(true)}
          className="lms-panel relative h-[92px] w-[92px] shrink-0 overflow-hidden rounded-xl sm:h-[150px] sm:w-[150px]"
          aria-label="Map"
        >
          <MapView lang={lang} compact labels={false} signal={signal} noise={noiseCircle(s)} pos={s.pos} className="h-full w-full" />
        </button>
      </div>

      {/* Stage */}
      <div className="relative z-10 min-h-0 flex-1 overflow-y-auto px-3 pb-3">
        <div className="mx-auto w-full max-w-2xl">
          {st.k === 'choose' && <MovePicker s={s} lang={lang} topics={topics} onMove={(i) => act({ a: 'move', i })} />}
          {(st.k === 'fight' || st.k === 'knocked') && (
            <FightView
              s={s}
              ctx={ctx}
              lang={lang}
              floaters={floaters.filter((f) => f.at === 'enemy')}
              hitKey={hitKey}
              hitHead={hitHead}
              onAnswer={onAnswer}
              onNext={onNext}
              onSkip={onSkip}
            />
          )}
          {st.k === 'loot' && <LootView s={s} ctx={ctx} lang={lang} act={act} known={known} />}
          {st.k === 'over' && <OverView s={s} lang={lang} />}
        </div>
      </div>

      {/* Bottom HUD */}
      {st.k !== 'over' && <BottomBar s={s} ctx={ctx} lang={lang} act={act} floaters={floaters.filter((f) => f.at === 'you')} />}

      {/* Overlays */}
      {hurtKey > 0 && <div key={`h${hurtKey}`} className="lms-hurt z-30" />}
      {noiseKey > 0 && <div key={`n${noiseKey}`} className="lms-noisefx z-30" />}
      {lowHp && <div className="lms-lowhp z-20" />}
      {banner && (
        <div key={banner.id} className="pointer-events-none absolute inset-x-0 top-[30%] z-40 flex justify-center px-4" onAnimationEnd={() => setBanner(null)}>
          <div className="lms-banner lms-display rounded-lg bg-slate-950/80 px-5 py-2 text-center text-3xl uppercase sm:text-5xl" style={{ color: banner.tone, boxShadow: `0 0 40px -10px ${banner.tone}` }}>
            {banner.text}
          </div>
        </div>
      )}
      {elim && (
        <div key={elim.id} className="pointer-events-none absolute inset-x-0 top-[38%] z-40 flex justify-center px-4" onAnimationEnd={() => setElim(null)}>
          <div className="lms-elim text-center">
            <div className="lms-display text-4xl uppercase text-rose-400 sm:text-6xl" style={{ textShadow: '0 0 30px rgb(244 63 94 / 0.8)' }}>
              ☠ {t.eliminated}
            </div>
            <div className="mt-1 text-lg font-semibold text-slate-100">
              {elim.name}
              {elim.head && <span className="ml-2 text-amber-300">✦ {t.headshot}</span>}
            </div>
          </div>
        </div>
      )}
      {toast && (
        <div
          key={toast.id}
          // In a fight the answers fill the lower screen, so the toast moves up and never covers them.
          className={cls(
            'pointer-events-none absolute inset-x-0 z-40 flex justify-center px-4',
            st.k === 'fight' || st.k === 'knocked' ? 'top-[6.5rem] sm:top-[4.75rem]' : 'bottom-[8.5rem]',
          )}
          onAnimationEnd={() => setToast(null)}
        >
          <div className="lms-banner rounded-full bg-emerald-400/95 px-4 py-1.5 text-sm font-bold text-emerald-950 shadow-lg">{toast.text}</div>
        </div>
      )}
      {paused && st.k !== 'over' && (
        <div className="absolute inset-0 z-[60] grid place-items-center bg-slate-950/75 p-4 backdrop-blur-xl" role="dialog" aria-modal="true" aria-labelledby="lms-paused">
          <div className="lms-panel lms-pop w-full max-w-sm rounded-3xl p-5 text-center">
            <div id="lms-paused" className="lms-display text-5xl uppercase text-slate-50">
              ⏸ {t.paused}
            </div>
            <p className="mt-2 text-sm text-slate-300">{t.pausedBody}</p>
            <button type="button" onClick={() => setPaused(false)} className="lms-cta lms-display mt-5 w-full rounded-2xl py-3 text-3xl uppercase" autoFocus>
              {t.resume}
            </button>
            <button
              type="button"
              onClick={() => {
                setPaused(false);
                act({ a: 'forfeit' });
              }}
              className="mt-3 w-full rounded-2xl border border-rose-500/50 py-2.5 text-sm font-semibold text-rose-300 hover:bg-rose-500/10"
            >
              {t.leaveMatch}
              <span className="block text-[11px] font-normal text-rose-200/70">{t.leaveHint}</span>
            </button>
          </div>
        </div>
      )}
      {bigMap && (
        <div className="absolute inset-0 z-50 grid place-items-center bg-slate-950/90 p-3" onClick={() => setBigMap(false)} role="dialog">
          <div className="relative aspect-square w-full max-w-[min(92vw,80vh)]">
            <MapView lang={lang} signal={signal} noise={noiseCircle(s)} pos={s.pos} className="h-full w-full rounded-2xl" />
            <div className="absolute right-2 top-2 rounded-full bg-slate-900/90 px-3 py-1 text-sm">✕</div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ───────────────────────── Matchmaking ───────────────────────── */

function Queue({ lang, mode, bots, onReady, onQuit }: { lang: string; mode: ModeId; bots: string[]; onReady: () => void; onQuit: () => void }) {
  const t = rs(lang);
  const total = MODES[mode].players;
  const [n, setN] = useState(1);
  const readyRef = useRef(onReady);
  readyRef.current = onReady;
  const [tip] = useState(() => t.tips[Math.floor(Math.random() * t.tips.length)]);
  useEffect(() => {
    const start = performance.now();
    const dur = 3400;
    const id = window.setInterval(() => {
      const p = Math.min(1, (performance.now() - start) / dur);
      const eased = 1 - Math.pow(1 - p, 2.2);
      setN(Math.max(1, Math.round(eased * total)));
      if (p >= 1) {
        window.clearInterval(id);
        window.setTimeout(() => readyRef.current(), 500);
      }
    }, 60);
    return () => window.clearInterval(id);
  }, [total]);
  const recent = bots.slice(Math.max(0, n - 7), n - 1).reverse();
  return (
    <div className="lms-grid relative flex h-full flex-col items-center justify-center gap-6 overflow-hidden p-6 text-center">
      <div className="lms-display text-[13px] uppercase tracking-[0.4em] text-sky-300">{t.modes[mode].name}</div>
      <div className="lms-display text-5xl uppercase text-slate-100 sm:text-7xl">{t.finding}</div>
      <div className="lms-display text-7xl text-amber-300 sm:text-8xl">{t.joined(n, total)}</div>
      <div className="h-36 w-full max-w-xs overflow-hidden">
        {recent.map((name, i) => (
          <div key={name} className="lms-rise truncate text-sm text-slate-400" style={{ opacity: 1 - i * 0.15 }}>
            + {name}
          </div>
        ))}
      </div>
      <p className="max-w-md text-sm text-slate-300">💡 {tip}</p>
      <button type="button" onClick={onQuit} className="text-xs uppercase tracking-widest text-slate-500 hover:text-slate-300">
        {t.back}
      </button>
    </div>
  );
}

/* ───────────────────────── Drop ───────────────────────── */

function Drop({ lang, s, ctx, chute, onJump, onQuit }: { lang: string; s: MatchState; ctx: MatchCtx; chute: boolean; onJump: (r: RegionId) => void; onQuit: () => void }) {
  const t = rs(lang);
  const [sel, setSel] = useState<RegionId | null>(null);
  const [left, setLeft] = useState(25);
  const [path] = useState(() => {
    const a = Math.random() * Math.PI * 2;
    const off = (Math.random() - 0.5) * 220;
    const cx = 500 + Math.cos(a + Math.PI / 2) * off;
    const cy = 500 + Math.sin(a + Math.PI / 2) * off;
    return { x1: cx - Math.cos(a) * 560, y1: cy - Math.sin(a) * 560, x2: cx + Math.cos(a) * 560, y2: cy + Math.sin(a) * 560 };
  });
  const ready = (r: RegionId | null) => !!r && (ctx.bank.loaded.has(r) || ctx.bank.qs.length > 300);
  const jumped = useRef(false);
  const jump = useCallback(
    (r: RegionId) => {
      if (jumped.current) return;
      jumped.current = true;
      onJump(r);
    },
    [onJump],
  );
  useEffect(() => {
    if (chute) return;
    const id = window.setInterval(() => setLeft((x) => Math.max(0, x - 1)), 1000);
    return () => window.clearInterval(id);
  }, [chute]);
  useEffect(() => {
    if (left > 0 || chute) return;
    const target = sel ?? REGIONS[Math.floor(Math.random() * REGIONS.length)].id;
    if (!ready(target) || jumped.current) return;
    setSel(target);
    jump(target);
  });
  const region = sel ? REGION_BY_ID[sel] : null;
  const heat = sel ? heatClass(s, sel) : null;
  const studied = sel
    ? (() => {
        const list = ctx.regionTopics[sel] ?? [];
        return { n: list.filter((slug) => ctx.mastery(slug).lessons > 0).length, total: list.length };
      })()
    : null;
  return (
    <div className="relative flex h-full flex-col">
      <div className="flex items-center justify-between gap-3 p-3">
        <div>
          <div className="lms-display text-3xl uppercase text-slate-100 sm:text-4xl">{t.chooseDrop}</div>
          <div className="text-xs text-slate-400">{t.dropHint}</div>
        </div>
        <div className="text-right">
          <div className="lms-display text-3xl text-amber-300">{left}s</div>
          <button type="button" onClick={onQuit} className="text-[11px] uppercase tracking-widest text-slate-500">
            {t.back}
          </button>
        </div>
      </div>
      <div className="relative min-h-0 flex-1">
        <div className="absolute inset-0 px-2">
          <MapView
            lang={lang}
            heat={s.heat}
            heatLabel={(r) => {
              const h = heatClass(s, r);
              return { text: t.heat[h], color: HEAT_COLOR[h] };
            }}
            selected={sel}
            onSelect={(r) => {
              if (chute) return;
              setSel(r);
              play('equip');
            }}
            plane={{ ...path, t: Math.min(1, (25 - left) / 25) }}
            className="h-full w-full"
          >
            {chute && sel && (
              <text x={REGION_BY_ID[sel].x} y={REGION_BY_ID[sel].y - 70} textAnchor="middle" fontSize="96" className="lms-chute-svg" pointerEvents="none">
                🪂
              </text>
            )}
          </MapView>
        </div>
      </div>
      <div className="p-3">
        <div className="lms-panel mx-auto flex max-w-2xl items-center gap-3 rounded-2xl p-3">
          {region && heat ? (
            <>
              <div className="text-3xl" aria-hidden>
                {region.icon}
              </div>
              <div className="min-w-0 flex-1">
                <div className="lms-display truncate text-2xl uppercase text-slate-100">{lang === 'es' ? region.name.es : region.name.en}</div>
                <div className="flex flex-wrap gap-x-3 text-xs text-slate-400">
                  <span style={{ color: HEAT_COLOR[heat] }}>{t.heat[heat]}</span>
                  <span>{t.dropping(s.heat[sel!] ?? 0)}</span>
                  {studied && <span>{t.studied(studied.n, studied.total)}</span>}
                </div>
              </div>
              <button
                type="button"
                disabled={!ready(sel) || chute}
                onClick={() => sel && jump(sel)}
                className="lms-cta lms-display rounded-xl px-6 py-2 text-3xl uppercase disabled:opacity-50"
              >
                {ready(sel) ? t.jump : '…'}
              </button>
            </>
          ) : (
            <div className="w-full text-center text-sm text-slate-300">{ctx.bank.qs.length ? t.chooseDrop : t.loadingIntel}</div>
          )}
        </div>
      </div>
    </div>
  );
}

/* ───────────────────────── HUD ───────────────────────── */

function TopBar({ s, lang }: { s: MatchState; lang: string }) {
  const t = rs(lang);
  const left = phaseLeft(s);
  const dur = phaseDef(s).dur;
  const urgent = !s.final && !s.rotated && left < 10;
  return (
    <div className="flex flex-wrap items-stretch gap-1.5">
      <div className="lms-panel flex items-center gap-1.5 rounded-lg px-2.5 py-1">
        <span className="text-sm" aria-hidden>
          👤
        </span>
        <span className="lms-display text-2xl leading-none text-slate-50">{s.alive}</span>
        <span className="text-[10px] uppercase tracking-wider text-slate-400">{t.alive}</span>
      </div>
      <div className="lms-panel flex items-center gap-1.5 rounded-lg px-2.5 py-1">
        <span className="text-sm" aria-hidden>
          ☠
        </span>
        <span className="lms-display text-2xl leading-none text-rose-300">{s.kills}</span>
      </div>
      <div className={cls('lms-panel flex min-w-[9.5rem] flex-1 flex-col justify-center rounded-lg px-2.5 py-1', urgent && 'ring-1 ring-fuchsia-400')}>
        {s.final ? (
          <div className="lms-display lms-blink text-xl uppercase leading-none text-amber-300">{t.finalCircle}</div>
        ) : (
          <>
            <div className="flex items-baseline justify-between gap-2">
              <span className="lms-display text-lg uppercase leading-none text-slate-200">
                {t.phase(s.phase + 1)}/{MODES[s.mode].phases.length}
              </span>
              <span className={cls('lms-display text-xl leading-none', urgent ? 'lms-blink text-fuchsia-300' : 'text-slate-50')}>{fmtTime(left)}</span>
            </div>
            <div className="mt-1 flex items-center gap-2">
              <Bar value={left} max={dur} color={s.rotated ? '#7dd3fc' : '#c084fc'} height={4} className="flex-1" />
              <span className={cls('whitespace-nowrap text-[10px] font-semibold uppercase tracking-wide', s.rotated ? 'text-sky-300' : 'text-fuchsia-300')}>
                {s.rotated ? `✓ ${t.inSignal}` : t.outside}
              </span>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function Feed({ lines, lang, topics, me }: { lines: MatchState['feed']; lang: string; topics: Record<string, TopicMeta>; me: string }) {
  const t = rs(lang);
  return (
    <ul className="flex flex-col gap-0.5" aria-live="off">
      {lines.map((l) => {
        const w = l.weapon ? topics[l.weapon] : null;
        const mine = l.killer === me || l.victim === me;
        return (
          <li key={l.id} className={cls('lms-feed flex w-fit max-w-full items-center gap-1.5 truncate rounded px-1.5 py-0.5 text-[11px] sm:text-xs', mine ? 'bg-amber-400/20 text-amber-100' : 'bg-slate-950/50 text-slate-300')}>
            {l.noise || !l.killer ? (
              <>
                <span className="text-fuchsia-300">≋ {lang === 'es' ? 'Ruido' : 'Noise'}</span>
                <span className="text-slate-500">›</span>
              </>
            ) : (
              <>
                <span className={cls('truncate font-semibold', l.killer === me ? 'text-amber-300' : 'text-slate-100')}>{l.killer}</span>
                <span className="shrink-0 rounded bg-slate-800/80 px-1 text-[10px] text-slate-300" title={w?.title}>
                  {w ? `${w.icon} ${w.short}` : '✊'}
                  {l.head ? ' ✦' : ''}
                </span>
              </>
            )}
            <span className={cls('truncate', l.victim === me ? 'font-semibold text-rose-300' : 'text-slate-400')}>{l.victim}</span>
            {l.you === 'victim' && <span className="sr-only">{t.eliminated}</span>}
          </li>
        );
      })}
    </ul>
  );
}

function BottomBar({ s, ctx, lang, act, floaters }: { s: MatchState; ctx: MatchCtx; lang: string; act: (a: Action) => void; floaters: Floater[] }) {
  const t = rs(lang);
  const st = s.stage;
  const busy = (st.k === 'fight' || st.k === 'knocked') && !st.ex.result;
  return (
    <div className="relative z-20 border-t border-slate-700/40 bg-slate-950/85 px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2 backdrop-blur sm:px-3">
      <div className="mx-auto flex max-w-3xl flex-col gap-2">
        <div className="relative flex items-center gap-2">
          {floaters.map((f) => (
            <span key={f.id} className={cls('lms-dmg lms-display bottom-2', f.big ? 'text-4xl' : 'text-3xl')} style={{ color: f.color }}>
              {f.text}
            </span>
          ))}
          <span className="lms-display w-9 text-right text-2xl leading-none" style={{ color: hpColor(s.hp) }}>
            {Math.round(s.hp)}
          </span>
          <Bar value={s.hp} color={hpColor(s.hp)} height={12} className="flex-1" />
          <span className="flex items-center gap-1 text-xs text-slate-300" title={t.vest}>
            🦺<b className={s.gear.vest ? 'text-slate-100' : 'text-slate-600'}>{s.gear.vest || '–'}</b>
          </span>
          <span className="flex items-center gap-1 text-xs text-slate-300" title={t.helmet}>
            ⛑️<b className={s.gear.helmet ? 'text-slate-100' : 'text-slate-600'}>{s.gear.helmet || '–'}</b>
          </span>
          {s.focus > 0 && <span className="rounded bg-sky-400/20 px-1.5 text-[10px] font-bold text-sky-200">{t.focusLeft(s.focus)}</span>}
        </div>
        <div className="flex items-stretch gap-1.5">
          {(['bandage', 'medkit', 'focus'] as ItemKind[]).map((k) => {
            const n = s.items[k];
            const useless = k !== 'focus' && s.hp >= 100;
            return (
              <button
                key={k}
                type="button"
                disabled={!n || busy || useless || st.k === 'over'}
                onClick={() => act({ a: 'use', item: k })}
                title={`${t.items[k]}: ${t.itemHelp[k]}`}
                aria-label={`${t.items[k]} (${n})`}
                className="lms-panel relative flex w-12 flex-col items-center justify-center rounded-lg py-1 text-lg disabled:opacity-35 sm:w-14"
              >
                <span aria-hidden>{ITEM_ICON[k]}</span>
                <span className="text-[10px] font-bold text-slate-200">{n}</span>
                {k === 'bandage' && <span className="sr-only">+{HEAL.bandage}</span>}
              </button>
            );
          })}
          {[0, 1].map((slot) => {
            const w = s.weapons[slot];
            const meta = w ? ctx.topics[w.topic] : undefined;
            const active = s.active === slot;
            const power = weaponPower(ctx, w);
            return (
              <button
                key={slot}
                type="button"
                disabled={!w || active || busy}
                onClick={() => act({ a: 'swap' })}
                className={cls(
                  'relative flex min-w-0 flex-1 items-center gap-1.5 rounded-lg border px-2 py-1 text-left',
                  active ? 'bg-slate-800/90' : 'bg-slate-900/60 opacity-80',
                )}
                style={{ borderColor: w ? `${RARITY_COLOR[w.rarity]}${active ? 'ff' : '66'}` : '#334155' }}
              >
                <span className="text-xl" aria-hidden>
                  {meta?.icon ?? '✊'}
                </span>
                <span className="min-w-0">
                  <span className={cls('lms-display block truncate text-lg uppercase leading-none', power.gold ? 'text-amber-300' : 'text-slate-100')}>
                    {meta?.short ?? (w ? w.topic : slot === 0 ? t.fists : t.noWeapon)}
                  </span>
                  <span className="block text-[10px] uppercase tracking-wide text-slate-400">
                    {w ? `${t.dmg} ${power.dmg}` : `${t.dmg} ${slot === 0 ? power.dmg : '–'}`}
                    {active && w && ' · ●'}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/* ───────────────────────── Moves ───────────────────────── */

function MovePicker({ s, lang, topics, onMove }: { s: MatchState; lang: string; topics: Record<string, TopicMeta>; onMove: (i: number) => void }) {
  const t = rs(lang);
  const st = s.stage;
  if (st.k !== 'choose') return null;
  const left = phaseLeft(s);
  return (
    <div className="pt-2">
      <div className="lms-display mb-2 text-center text-2xl uppercase tracking-wide text-slate-300">{t.whatNext}</div>
      <div className="grid gap-2 sm:grid-cols-3">
        {st.moves.map((m, i) => (
          <MoveCard key={`${m.kind}-${i}`} m={m} i={i} s={s} lang={lang} topics={topics} left={left} onMove={onMove} />
        ))}
      </div>
    </div>
  );
}

function MoveCard({ m, i, s, lang, topics, left, onMove }: { m: Move; i: number; s: MatchState; lang: string; topics: Record<string, TopicMeta>; left: number; onMove: (i: number) => void }) {
  const t = rs(lang);
  let icon = '⚔️';
  let title = '';
  let body: ReactNode = '';
  let risk = 0;
  let loot = 0;
  let tone = '#94a3b8';
  let extra: ReactNode = null;
  switch (m.kind) {
    case 'hunt': {
      const b = s.bots[m.bot];
      const w = topics[b.weapon];
      const revenge = s.revenge && !s.revenge.used && b.name === s.revenge.name;
      icon = revenge ? '☠️' : '⚔️';
      title = revenge ? t.moves.revenge : t.moves.hunt;
      body = t.moves.huntBody(b.name, m.distance);
      extra = w ? (
        <div className="mt-1.5 truncate text-[11px] text-slate-400">
          {t.enemyModel}: <span className="text-slate-200">{w.icon} {w.short}</span>
        </div>
      ) : null;
      risk = revenge ? 3 : 2;
      loot = 2;
      tone = revenge ? '#f43f5e' : '#fb923c';
      break;
    }
    case 'search':
      icon = '🏚️';
      title = t.moves.search;
      body = t.moves.searchBody(t.places[m.place % t.places.length]);
      risk = 1;
      loot = 2;
      tone = '#38bdf8';
      break;
    case 'airdrop':
      icon = '📦';
      title = t.moves.airdrop;
      body = t.moves.airdropBody;
      risk = 3;
      loot = 3;
      tone = '#f43f5e';
      break;
    case 'rotate':
      icon = '🏃';
      title = t.moves.rotate;
      body = t.moves.rotateBody;
      risk = 1;
      loot = 0;
      tone = '#7dd3fc';
      extra = <div className={cls('mt-1.5 text-[11px] font-semibold', left < 12 ? 'lms-blink text-fuchsia-300' : 'text-slate-400')}>{t.noiseIn} {fmtTime(left)}</div>;
      break;
    case 'wait':
      icon = '⏩';
      title = t.moves.wait;
      body = t.moves.waitBody;
      risk = 0;
      loot = 0;
      tone = '#a78bfa';
      break;
  }
  return (
    <button
      type="button"
      onClick={() => onMove(i)}
      className="lms-panel lms-rise group relative flex items-start gap-3 rounded-2xl p-3 text-left transition hover:-translate-y-0.5 hover:bg-slate-800/80 sm:flex-col sm:gap-2"
      style={{ animationDelay: `${i * 60}ms`, boxShadow: `inset 0 0 0 1px ${tone}55, 0 10px 30px -18px ${tone}` }}
    >
      <span className="absolute right-2 top-2 rounded bg-slate-800 px-1.5 text-[10px] font-bold text-slate-400">{i + 1}</span>
      <span className="text-3xl" aria-hidden>
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="lms-display block text-[26px] uppercase leading-none" style={{ color: tone }}>
          {title}
        </span>
        <span className="mt-1 block text-[13px] leading-snug text-slate-200">{body}</span>
        {extra}
        <span className="mt-2 flex gap-3 text-[10px] uppercase tracking-wider text-slate-400">
          <span className="flex items-center gap-1">
            {t.risk} <Pips n={risk} color="#fb7185" />
          </span>
          <span className="flex items-center gap-1">
            {t.lootLabel} <Pips n={loot} color="#fbbf24" />
          </span>
        </span>
      </span>
    </button>
  );
}

/* ───────────────────────── Fight ───────────────────────── */

function FightView({
  s,
  ctx,
  lang,
  floaters,
  hitKey,
  hitHead,
  onAnswer,
  onNext,
  onSkip,
}: {
  s: MatchState;
  ctx: MatchCtx;
  lang: string;
  floaters: Floater[];
  hitKey: number;
  hitHead: boolean;
  onAnswer: (pick: number) => void;
  onNext: () => void;
  onSkip: () => void;
}) {
  const t = rs(lang);
  const st = s.stage;
  if (st.k !== 'fight' && st.k !== 'knocked') return null;
  const ex = st.ex;
  const enemy = st.enemy;
  const q = ctx.bank.qs[ex.qi];
  const knocked = st.k === 'knocked';
  if (!q) return <div className="p-6 text-center text-slate-400">{t.loading}</div>;
  return (
    <div className="flex flex-col gap-2 pt-1">
      {enemy && <EnemyPanel s={s} enemy={enemy} lang={lang} topics={ctx.topics} floaters={floaters} hitKey={hitKey} hitHead={hitHead} />}
      {knocked && (
        <div className="lms-pop rounded-xl border border-rose-500/60 bg-rose-950/60 px-3 py-2 text-center">
          <div className="lms-display lms-blink text-3xl uppercase text-rose-300">{t.secondWind}</div>
        </div>
      )}
      <QuestionCard key={`${ex.qi}-${ex.startT}`} s={s} ctx={ctx} ex={ex} enemy={enemy} lang={lang} onAnswer={onAnswer} onNext={onNext} onSkip={onSkip} />
    </div>
  );
}

function EnemyPanel({
  s,
  enemy,
  lang,
  topics,
  floaters,
  hitKey,
  hitHead,
}: {
  s: MatchState;
  enemy: Enemy;
  lang: string;
  topics: Record<string, TopicMeta>;
  floaters: Floater[];
  hitKey: number;
  hitHead: boolean;
}) {
  const t = rs(lang);
  const b = s.bots[enemy.bot];
  const w = topics[b.weapon];
  const tagTone = enemy.tag === 'champion' || enemy.tag === 'revenge' ? '#f43f5e' : enemy.tag === 'hunt' ? '#fb923c' : '#fbbf24';
  return (
    <div className="lms-panel relative overflow-visible rounded-2xl p-3" style={{ boxShadow: `inset 0 0 0 1px ${tagTone}55` }}>
      {hitKey > 0 && <span key={hitKey} className="lms-hitmarker" style={{ color: hitHead ? '#fde047' : '#f8fafc' }} />}
      {floaters.map((f) => (
        <span key={f.id} className={cls('lms-dmg lms-display top-2', f.big ? 'text-5xl' : 'text-4xl')} style={{ color: f.color }}>
          {f.text}
        </span>
      ))}
      <div className="flex items-center gap-3">
        <div className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-rose-500/15 text-2xl ring-1 ring-rose-400/50" aria-hidden>
          {enemy.tag === 'champion' ? '👑' : enemy.tag === 'revenge' ? '☠️' : '🎯'}
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-[11px] font-bold uppercase tracking-wider" style={{ color: tagTone }}>
            {t.tag[enemy.tag]}
          </div>
          <div className="flex items-baseline gap-2">
            <span className="lms-display truncate text-2xl uppercase leading-none text-slate-50">{b.name}</span>
            {b.kills > 0 && <span className="shrink-0 text-[11px] text-slate-400">☠ {t.kills_n(b.kills)}</span>}
          </div>
          <div className="mt-0.5 flex flex-wrap gap-x-2 text-[11px] text-slate-400">
            {w && (
              <span>
                {t.enemyModel}: <span className="text-slate-200">{w.icon} {w.short}</span>
              </span>
            )}
            <span>🛡 {enemy.armor ? t.armor(enemy.armor) : '–'}</span>
            <span>{t.distance(enemy.distance)}</span>
          </div>
        </div>
      </div>
      <div className="mt-2 flex items-center gap-2">
        <Bar value={enemy.hp} color={enemy.hp > 50 ? '#f87171' : '#fb923c'} height={10} className="flex-1" />
        <span className="lms-display w-8 text-right text-xl leading-none text-rose-200">{Math.round(enemy.hp)}</span>
      </div>
    </div>
  );
}

function QuestionCard({
  s,
  ctx,
  ex,
  enemy,
  lang,
  onAnswer,
  onNext,
  onSkip,
}: {
  s: MatchState;
  ctx: MatchCtx;
  ex: Exchange;
  enemy: Enemy | null;
  lang: string;
  onAnswer: (pick: number) => void;
  onNext: () => void;
  onSkip: () => void;
}) {
  const t = rs(lang);
  const q = ctx.bank.qs[ex.qi];
  const res = ex.result;
  const w = s.weapons[s.active];
  const mine = w ? ctx.topics[w.topic] : undefined;
  const theirs = enemy ? ctx.topics[s.bots[enemy.bot].weapon] : undefined;
  const qTopic = ctx.topics[q.s];
  const remaining = Math.max(0, ex.startT + ex.clock - s.t);
  const explainMs = Math.min(14000, 4000 + (q.e ? wordCount({ q: q.e, o: [] }) * 60 : 0));
  const resultRef = useRef<HTMLDivElement>(null);
  // On a phone the result and explanation land below the fold: bring them into view.
  useEffect(() => {
    if (!res) return;
    resultRef.current?.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' });
  }, [res]);

  // Wrong answers: give the explanation time, then move on (the Noise is paused meanwhile).
  useEffect(() => {
    if (!res || res.correct || s.stage.k === 'over') return;
    const id = window.setTimeout(onNext, explainMs + 1500);
    return () => window.clearTimeout(id);
  }, [res, explainMs, onNext, s.stage.k]);

  let header: ReactNode;
  if (ex.mode === 'attack')
    header = (
      <span className="text-amber-300">
        ◎ {t.yourShot}
        {mine ? ` · ${mine.icon} ${mine.short}` : ` · ✊ ${t.fists}`}
      </span>
    );
  else if (ex.mode === 'defend')
    header = (
      <span className="text-rose-300">
        ⚠ {t.incoming} · {t.counterWith}
        {theirs ? `: ${theirs.icon} ${theirs.short}` : ''}
      </span>
    );
  else header = <span className="text-rose-300">♥ {t.secondWind}</span>;

  return (
    <div className="lms-panel lms-pop overflow-hidden rounded-2xl">
      <div className="flex items-center justify-between gap-2 border-b border-slate-700/40 px-3 py-2 text-[11px] font-bold uppercase tracking-wider">
        <span className="truncate">{header}</span>
        {!res && <span className={cls('lms-display shrink-0 text-xl', remaining < 3200 ? 'lms-blink text-rose-300' : 'text-slate-200')}>{Math.ceil(remaining / 1000)}s</span>}
      </div>
      {!res && (
        <div className="relative h-1.5 bg-slate-800">
          <div
            className="absolute inset-y-0 left-0 transition-[width] duration-200 ease-linear"
            style={{
              width: `${(remaining / ex.clock) * 100}%`,
              background: remaining >= (1 - ex.window) * ex.clock ? '#fde047' : remaining < 3200 ? '#f87171' : '#e2e8f0',
            }}
          />
          <div className="absolute inset-y-0 w-0.5 bg-slate-950" style={{ left: `${(1 - ex.window) * 100}%` }} title={t.headshot} />
        </div>
      )}
      <div className="p-3 sm:p-4">
        {qTopic && (
          <div className="mb-1 text-[11px] uppercase tracking-wide text-slate-500">
            {qTopic.icon} {qTopic.short}
          </div>
        )}
        <p className="text-[15px] font-medium leading-snug text-slate-50 sm:text-lg">{q.q}</p>
        <div className="mt-3 grid gap-2">
          {ex.order.map((oi, idx) => {
            const isRight = oi === q.c;
            const isPicked = res && res.picked === oi;
            const state = !res ? 'idle' : isRight ? 'right' : isPicked ? 'wrong' : 'dim';
            return (
              <button
                key={oi}
                type="button"
                disabled={!!res}
                onClick={() => onAnswer(oi)}
                className={cls(
                  'flex items-start gap-2.5 rounded-xl border px-3 py-2.5 text-left text-[14px] leading-snug transition sm:text-[15px]',
                  state === 'idle' && 'border-slate-600/60 bg-slate-800/70 text-slate-100 hover:border-amber-300/70 hover:bg-slate-700/70 active:scale-[0.99]',
                  state === 'right' && 'border-emerald-400 bg-emerald-500/20 text-emerald-50',
                  state === 'wrong' && 'border-rose-500 bg-rose-500/20 text-rose-50',
                  state === 'dim' && 'border-slate-700/50 bg-slate-800/40 text-slate-400',
                )}
              >
                <span className="lms-display mt-[1px] grid h-6 w-6 shrink-0 place-items-center rounded bg-slate-900/80 text-base text-slate-300">
                  {state === 'right' ? '✓' : state === 'wrong' ? '✕' : 'ABCD'[idx]}
                </span>
                <span>{q.o[oi]}</span>
              </button>
            );
          })}
        </div>
        {!res && s.skips > 0 && (
          <button type="button" onClick={onSkip} className="mt-2.5 w-full text-center text-[11px] text-slate-500 underline-offset-2 hover:text-slate-300 hover:underline">
            ⚑ {t.unclear(s.skips)}
          </button>
        )}
        {res && (
          <div ref={resultRef} className="lms-rise mt-3 scroll-mb-4">
            {res.correct ? (
              <div className="lms-display text-center text-3xl uppercase" style={{ color: res.head ? '#fde047' : '#4ade80' }}>
                {res.killed ? `☠ ${t.eliminated}` : res.head ? `✦ ${t.headshot} −${res.dealt}` : `${t.hit} −${res.dealt}`}
              </div>
            ) : (
              <div className="rounded-xl border border-slate-700/60 bg-slate-950/60 p-3">
                <div className="mb-1 flex items-center justify-between gap-2">
                  <span className="lms-display text-2xl uppercase text-rose-300">{res.picked === null ? t.tooSlow : t.missed}</span>
                  <span className="text-xs text-rose-200">−{res.taken} HP</span>
                </div>
                {q.e && (
                  <p className="text-[13px] leading-relaxed text-slate-200 sm:text-sm">
                    <b className="text-emerald-300">{t.why}: </b>
                    {q.e}
                  </p>
                )}
                {s.stage.k !== 'over' && (
                  <>
                    <div className="mt-3 flex items-center gap-2 text-[10px] uppercase tracking-widest text-slate-500">
                      <span>{t.reloading}</span>
                      <div className="h-1 flex-1 overflow-hidden rounded bg-slate-800">
                        <div className="lms-clock h-full bg-slate-500" style={{ animationDuration: `${explainMs + 1500}ms` }} />
                      </div>
                    </div>
                    <button type="button" onClick={onNext} className="lms-display mt-3 w-full rounded-xl bg-slate-100 py-2 text-2xl uppercase text-slate-900 hover:bg-white">
                      {t.continue} ↵
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/* ───────────────────────── Loot ───────────────────────── */

function LootView({ s, ctx, lang, act, known }: { s: MatchState; ctx: MatchCtx; lang: string; act: (a: Action) => void; known: Record<string, 1> }) {
  const t = rs(lang);
  const st = s.stage;
  if (st.k !== 'loot') return null;
  const title = st.source === 'crate' && st.place !== undefined ? `🏚️ ${t.places[st.place % t.places.length]}` : t.loot[st.source];
  const weapons = st.items.map((it, i) => ({ it, i })).filter(({ it }) => it.kind === 'weapon');
  const gear = st.items.map((it, i) => ({ it, i })).filter(({ it }) => it.kind !== 'weapon');
  return (
    <div className="flex flex-col gap-3 pt-2">
      <div className="lms-display text-center text-3xl uppercase text-slate-100">{title}</div>
      {gear.length > 0 && (
        <div className="flex flex-wrap justify-center gap-2">
          {gear.map(({ it, i }) => (
            <GearChip key={i} it={it} lang={lang} />
          ))}
        </div>
      )}
      {weapons.map(({ it, i }) => {
        const w = it.weapon!;
        const meta = ctx.topics[w.topic];
        const power = weaponPower(ctx, w);
        const isNew = !known[w.topic];
        const full = !!s.weapons[0] && !!s.weapons[1];
        return (
          <div key={i} className="lms-rise" style={{ animationDelay: `${i * 70}ms` }}>
            <WeaponCard meta={meta} weapon={w} power={power} lang={lang} isNew={isNew}>
              <div className="mt-2.5 flex flex-wrap gap-2">
                {it.taken ? (
                  <span className="rounded-lg bg-emerald-400/15 px-3 py-1.5 text-sm font-semibold text-emerald-300">✓ {t.taken}</span>
                ) : it.left && !full ? (
                  <span className="rounded-lg bg-slate-800 px-3 py-1.5 text-sm text-slate-400">{t.worse}</span>
                ) : full ? (
                  [0, 1].map((slot) => {
                    const cur = s.weapons[slot];
                    const cm = cur ? ctx.topics[cur.topic] : undefined;
                    return (
                      <button
                        key={slot}
                        type="button"
                        onClick={() => act({ a: 'take', i, slot: slot as 0 | 1 })}
                        className="flex-1 rounded-lg border border-amber-300/50 bg-amber-300/10 px-3 py-1.5 text-left text-sm text-amber-100 hover:bg-amber-300/20"
                      >
                        ⇄ {t.replace(slot + 1)}
                        <span className="block truncate text-[11px] text-slate-400">
                          {cm ? `${cm.icon} ${cm.short}` : t.noWeapon}
                        </span>
                      </button>
                    );
                  })
                ) : (
                  <button type="button" onClick={() => act({ a: 'take', i })} className="rounded-lg bg-amber-300 px-4 py-1.5 text-sm font-bold text-slate-900 hover:bg-amber-200">
                    {t.take}
                  </button>
                )}
              </div>
            </WeaponCard>
          </div>
        );
      })}
      <button type="button" onClick={() => act({ a: 'lootDone' })} className="lms-cta lms-display mt-1 rounded-2xl py-3 text-3xl uppercase">
        {t.continue} ↵
      </button>
    </div>
  );
}

function GearChip({ it, lang }: { it: LootItem; lang: string }) {
  const t = rs(lang);
  const icon = it.kind === 'vest' ? '🦺' : it.kind === 'helmet' ? '⛑️' : ITEM_ICON[it.kind as ItemKind];
  const label =
    it.kind === 'vest' ? `${t.vest} ${t.level(it.level ?? 1)}` : it.kind === 'helmet' ? `${t.helmet} ${t.level(it.level ?? 1)}` : `${t.items[it.kind as ItemKind]} ×${it.count ?? 1}`;
  const levelColor = it.level === 3 ? '#a855f7' : it.level === 2 ? '#3b82f6' : '#a3a3a3';
  return (
    <div
      className={cls('lms-pop flex items-center gap-2 rounded-xl border px-3 py-2', it.taken ? 'bg-slate-800/80' : 'bg-slate-900/50 opacity-60')}
      style={{ borderColor: it.level ? levelColor : '#475569' }}
    >
      <span className="text-xl" aria-hidden>
        {icon}
      </span>
      <span className="text-sm text-slate-100">{label}</span>
      <span className={cls('text-[10px] font-bold uppercase', it.taken ? 'text-emerald-300' : 'text-slate-500')}>
        {it.taken ? (it.kind === 'vest' || it.kind === 'helmet' ? t.taken : t.inPack) : it.kind === 'vest' || it.kind === 'helmet' ? t.worse : t.full}
      </span>
    </div>
  );
}

/* ───────────────────────── End ───────────────────────── */

function OverView({ s, lang }: { s: MatchState; lang: string }) {
  const t = rs(lang);
  const won = s.stage.k === 'over' && s.stage.won;
  return (
    <div className="relative grid min-h-[60vh] place-items-center overflow-hidden text-center">
      {won && <div className="lms-rays pointer-events-none absolute left-1/2 top-1/2 h-[160vmax] w-[160vmax] -translate-x-1/2 -translate-y-1/2" />}
      <div className="relative">
        <div
          className={cls('lms-elim lms-display text-6xl uppercase sm:text-8xl', won ? 'text-amber-300' : 'text-rose-400')}
          style={{ animationDuration: '4s', textShadow: won ? '0 0 50px rgb(251 191 36 / 0.8)' : '0 0 40px rgb(244 63 94 / 0.7)' }}
        >
          {won ? t.victory : t.defeat}
        </div>
        <div className="lms-display mt-3 text-4xl text-slate-100">{t.place(s.placement ?? 0, MODES[s.mode].players)}</div>
        <div className="mt-1 text-sm text-slate-400">
          ☠ {t.kills_n(s.kills)}
          {!won && aliveBots(s).length > 0 && ` · ${aliveBots(s).length} ${t.alive.toLowerCase()}`}
        </div>
      </div>
    </div>
  );
}

export default Match;
