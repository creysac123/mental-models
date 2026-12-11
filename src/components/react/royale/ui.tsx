/**
 * Small shared pieces for Last Mind Standing: rank badge, avatar frame, bars,
 * rarity chips and the weapon (mental model) card.
 */
import type { ReactNode } from 'react';
import { FRAMES, RARITY_COLOR, WEAPON_CLASS } from '@/lib/royale/config';
import { DIVISION_ROMAN, rankOf } from '@/lib/royale/profile';
import { rs } from '@/lib/royale/strings';
import type { Rarity, TopicMeta, Weapon } from '@/lib/royale/types';

export function cls(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ');
}

export function RankBadge({ rp, lang, size = 44, showName = true }: { rp: number; lang: string; size?: number; showName?: boolean }) {
  const r = rankOf(rp);
  const name = lang === 'es' ? r.tier.name.es : r.tier.name.en;
  return (
    <div className="flex items-center gap-2">
      <svg width={size} height={size * 1.12} viewBox="0 0 40 45" aria-hidden className="shrink-0 drop-shadow">
        <defs>
          <linearGradient id={`rb-${r.tier.id}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={r.tier.color} />
            <stop offset="1" stopColor="#0f172a" />
          </linearGradient>
        </defs>
        <path d="M20 2 37 8v14c0 11-8 18-17 21C11 40 3 33 3 22V8Z" fill={`url(#rb-${r.tier.id})`} stroke={r.tier.color} strokeWidth="2" />
        <text x="20" y="27" textAnchor="middle" fontSize="15" fontWeight="800" fill="#0b1020" fontFamily="Teko Variable, sans-serif">
          {DIVISION_ROMAN[r.division] || '★'}
        </text>
      </svg>
      {showName && (
        <div className="leading-tight">
          <div className="lms-display text-xl uppercase" style={{ color: r.tier.color }}>
            {name} {DIVISION_ROMAN[r.division]}
          </div>
          <div className="text-[11px] text-slate-400">
            {rp} {rs(lang).rp}
            {r.nextAt !== null && <span className="text-slate-500"> / {r.nextAt}</span>}
          </div>
        </div>
      )}
    </div>
  );
}

export function Avatar({ name, frame, size = 40 }: { name: string; frame: string; size?: number }) {
  const f = FRAMES[frame] ?? FRAMES.none;
  const initials = name.replace(/[^A-Za-z0-9]/g, '').slice(0, 2).toUpperCase() || '?';
  return (
    <div
      className="lms-display grid shrink-0 place-items-center rounded-full bg-slate-800 text-slate-100"
      style={{
        width: size,
        height: size,
        fontSize: size * 0.48,
        boxShadow: `0 0 0 2px ${f.ring}, 0 0 14px 2px ${f.glow}`,
      }}
      aria-hidden
    >
      {initials}
    </div>
  );
}

export function Bar({
  value,
  max = 100,
  color,
  className,
  height = 8,
}: {
  value: number;
  max?: number;
  color: string;
  className?: string;
  height?: number;
}) {
  const pct = Math.max(0, Math.min(100, (value / max) * 100));
  return (
    <div className={cls('relative overflow-hidden rounded-full bg-slate-800/80', className)} style={{ height }}>
      <div className="absolute inset-y-0 left-0 rounded-full transition-[width] duration-500 ease-out" style={{ width: `${pct}%`, background: color }} />
    </div>
  );
}

export function hpColor(hp: number): string {
  if (hp > 60) return '#4ade80';
  if (hp > 30) return '#facc15';
  return '#f87171';
}

export function RarityDot({ rarity }: { rarity: Rarity }) {
  return <span className="inline-block h-2 w-2 shrink-0 rounded-full" style={{ background: RARITY_COLOR[rarity], boxShadow: `0 0 8px ${RARITY_COLOR[rarity]}` }} />;
}

export function Pips({ n, of = 3, color }: { n: number; of?: number; color: string }) {
  return (
    <span className="inline-flex gap-0.5" aria-label={`${n}/${of}`}>
      {Array.from({ length: of }, (_, i) => (
        <span key={i} className="h-1.5 w-3 rounded-sm" style={{ background: i < n ? color : '#334155' }} />
      ))}
    </span>
  );
}

export interface PowerView {
  dmg: number;
  clockS: number;
  gold: boolean;
  scope: boolean;
  mag: boolean;
}

/** A mental model shown as a weapon: what it is (the learning) and what it does (the game). */
export function WeaponCard({
  meta,
  weapon,
  power,
  lang,
  compact = false,
  children,
  isNew = false,
}: {
  meta: TopicMeta | undefined;
  weapon: Weapon;
  power: PowerView;
  lang: string;
  compact?: boolean;
  children?: ReactNode;
  isNew?: boolean;
}) {
  const t = rs(lang);
  const color = RARITY_COLOR[weapon.rarity];
  const cl = WEAPON_CLASS[meta?.level ?? 0];
  return (
    <div
      className={cls('relative overflow-hidden rounded-xl border bg-slate-900/80 p-3', power.gold && 'lms-glow')}
      style={{ borderColor: `${color}aa`, boxShadow: `inset 0 0 30px -12px ${color}` }}
    >
      <div className="flex items-start gap-3">
        <div
          className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-2xl"
          style={{ background: `${color}22`, boxShadow: `0 0 0 1px ${color}66` }}
          aria-hidden
        >
          {meta?.icon ?? '❔'}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="lms-display text-[22px] uppercase leading-none" style={{ color: power.gold ? '#fbbf24' : '#f8fafc' }}>
              {meta?.short ?? weapon.topic}
            </span>
            {isNew && <span className="rounded bg-emerald-400 px-1.5 py-0.5 text-[10px] font-bold uppercase text-emerald-950">{t.newBadge}</span>}
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] uppercase tracking-wide text-slate-400">
            <span style={{ color }}>{weapon.rarity}</span>
            <span>·</span>
            <span>{lang === 'es' ? cl.name.es : cl.name.en}</span>
            <span>·</span>
            <span className="text-slate-200">
              {t.dmg} {power.dmg}
            </span>
            {power.scope && <span title={t.attachmentHelp.scope}>🔭</span>}
            {power.mag && <span title={t.attachmentHelp.mag}>🧲</span>}
            {power.gold && <span title={t.attachmentHelp.gold}>✨</span>}
          </div>
          {!compact && meta?.tagline && <p className="mt-1.5 text-[13px] leading-snug text-slate-300">{meta.tagline}</p>}
        </div>
      </div>
      {children}
    </div>
  );
}

export function fmtTime(sec: number): string {
  const s = Math.max(0, Math.ceil(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
