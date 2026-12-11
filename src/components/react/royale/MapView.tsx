/**
 * The Lattice: the island map. Regions are Voronoi cells (one per discipline)
 * clipped to a hand-tuned coastline. Used full size for the drop and as the
 * in-match minimap (Signal circle, Noise, your position).
 */
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { ISLAND, REGIONS, REGION_CELLS } from '@/lib/royale/config';
import type { RegionId, Zone } from '@/lib/royale/types';

function smoothPath(pts: [number, number][]): string {
  const mid = (a: [number, number], b: [number, number]) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const n = pts.length;
  const start = mid(pts[n - 1], pts[0]);
  let d = `M${start[0].toFixed(1)},${start[1].toFixed(1)}`;
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    const m = mid(p, pts[(i + 1) % n]);
    d += `Q${p[0].toFixed(1)},${p[1].toFixed(1)} ${m[0].toFixed(1)},${m[1].toFixed(1)}`;
  }
  return `${d}Z`;
}

const ISLAND_PATH = smoothPath(ISLAND);
const CELL_PATHS = Object.fromEntries(
  REGIONS.map((r) => [r.id, `M${REGION_CELLS[r.id].map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join('L')}Z`]),
) as Record<RegionId, string>;

export interface MapViewProps {
  lang: string;
  className?: string;
  /** Drop map: per-region player counts and heat labels. */
  heat?: Partial<Record<RegionId, number>>;
  heatLabel?: (r: RegionId) => { text: string; color: string } | null;
  selected?: RegionId | null;
  onSelect?: (r: RegionId) => void;
  /** Where you must be when the circle closes. */
  signal?: Zone | null;
  /** The closing wall: everything outside is the Noise. */
  noise?: Zone | null;
  pos?: { x: number; y: number } | null;
  plane?: { x1: number; y1: number; x2: number; y2: number; t: number } | null;
  labels?: boolean;
  compact?: boolean;
  /** Extra SVG drawn on top, in map coordinates (40–960). */
  children?: ReactNode;
}

export function MapView({
  lang,
  className,
  heat,
  heatLabel,
  selected,
  onSelect,
  signal,
  noise,
  pos,
  plane,
  labels = true,
  compact = false,
  children,
}: MapViewProps) {
  const uid = useId().replace(/:/g, '');
  // Labels keep a readable size on small screens: measure the drawn map and scale the text up.
  const ref = useRef<SVGSVGElement>(null);
  const [px, setPx] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!labels || !el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      setPx(Math.min(r.width, r.height));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [labels]);
  const unit = px > 0 ? 920 / px : 1; // map units per screen pixel
  const small = px > 0 && px < 520;
  const nameSize = Math.max(27, 14 * unit);
  const chipSize = Math.max(19, 10.5 * unit);
  const iconSize = Math.max(44, 22 * unit);
  return (
    <svg ref={ref} viewBox="40 40 920 920" className={className} role={onSelect ? 'group' : 'img'} aria-label="Map">
      <defs>
        <pattern id={`g${uid}`} width="46" height="46" patternUnits="userSpaceOnUse">
          <path d="M46 0H0V46" fill="none" stroke="#1e3a5f" strokeWidth="1" opacity="0.5" />
        </pattern>
        <radialGradient id={`sea${uid}`} cx="50%" cy="50%" r="60%">
          <stop offset="0" stopColor="#0c2340" />
          <stop offset="1" stopColor="#050b16" />
        </radialGradient>
        <clipPath id={`clip${uid}`}>
          <path d={ISLAND_PATH} />
        </clipPath>
        {noise && (
          <mask id={`nm${uid}`}>
            <rect x="0" y="0" width="1000" height="1000" fill="white" />
            <circle cx={noise.x} cy={noise.y} r={noise.r} fill="black" />
          </mask>
        )}
      </defs>
      <rect x="0" y="0" width="1000" height="1000" fill={`url(#sea${uid})`} />
      <rect x="0" y="0" width="1000" height="1000" fill={`url(#g${uid})`} />
      {/* Coast glow */}
      <path d={ISLAND_PATH} fill="none" stroke="#38bdf8" strokeOpacity="0.18" strokeWidth={compact ? 10 : 18} />
      <g clipPath={`url(#clip${uid})`}>
        <rect x="0" y="0" width="1000" height="1000" fill="#1f2a1e" />
        {REGIONS.map((r) => {
          const isSel = selected === r.id;
          return (
            <path
              key={r.id}
              d={CELL_PATHS[r.id]}
              fill={r.color}
              fillOpacity={isSel ? 0.5 : compact ? 0.22 : 0.2}
              stroke="#0b1220"
              strokeWidth={compact ? 3 : 4}
              className={onSelect ? 'cursor-pointer transition-[fill-opacity] duration-200 hover:fill-opacity-40' : undefined}
              onClick={onSelect ? () => onSelect(r.id) : undefined}
            />
          );
        })}
        {/* Terrain texture */}
        <rect x="0" y="0" width="1000" height="1000" fill={`url(#g${uid})`} opacity="0.6" pointerEvents="none" />
      </g>
      <path d={ISLAND_PATH} fill="none" stroke="#e2e8f0" strokeOpacity="0.35" strokeWidth="2.5" pointerEvents="none" />
      {selected && !compact && (
        <path d={CELL_PATHS[selected]} fill="none" stroke="#fde047" strokeWidth="5" clipPath={`url(#clip${uid})`} pointerEvents="none" />
      )}

      {noise && (
        <g pointerEvents="none">
          <rect x="0" y="0" width="1000" height="1000" fill="#7e22ce" opacity="0.42" mask={`url(#nm${uid})`} />
          <circle cx={noise.x} cy={noise.y} r={noise.r} fill="none" stroke="#c084fc" strokeWidth={compact ? 6 : 4} />
        </g>
      )}
      {signal && (
        <circle
          cx={signal.x}
          cy={signal.y}
          r={signal.r}
          fill="none"
          stroke="#f8fafc"
          strokeWidth={compact ? 7 : 4}
          strokeDasharray={compact ? undefined : '14 10'}
          pointerEvents="none"
        />
      )}

      {labels &&
        REGIONS.map((r) => {
          const h = heatLabel?.(r.id);
          const name = lang === 'es' ? r.name.es : r.name.en;
          const shown = small ? (lang === 'es' ? r.short.es : r.short.en) : name;
          const chip = h && heat ? `${h.text} · ${heat[r.id] ?? 0}` : '';
          const chipW = chip.length * chipSize * 0.5 + chipSize * 1.4;
          return (
            <g
              key={r.id}
              transform={`translate(${r.x},${r.y})`}
              pointerEvents={onSelect ? 'auto' : 'none'}
              onClick={onSelect ? () => onSelect(r.id) : undefined}
              onKeyDown={
                onSelect
                  ? (e) => {
                      if (e.key !== 'Enter' && e.key !== ' ') return;
                      e.preventDefault();
                      onSelect(r.id);
                    }
                  : undefined
              }
              role={onSelect ? 'button' : undefined}
              tabIndex={onSelect ? 0 : undefined}
              aria-label={onSelect ? name : undefined}
              aria-pressed={onSelect ? selected === r.id : undefined}
              className={onSelect ? 'cursor-pointer outline-none focus-visible:[&>text]:fill-amber-300' : undefined}
            >
              <text y={-6 * (iconSize / 44)} textAnchor="middle" fontSize={iconSize}>
                {r.icon}
              </text>
              <text
                y={34 * (nameSize / 27)}
                textAnchor="middle"
                fontSize={nameSize}
                fontWeight="600"
                fill="#f8fafc"
                stroke="#020617"
                strokeWidth="6"
                paintOrder="stroke"
                style={{ fontFamily: 'Teko Variable, sans-serif', letterSpacing: '0.04em', textTransform: 'uppercase' }}
              >
                {shown}
              </text>
              {h && heat && (
                <g transform={`translate(0,${34 * (nameSize / 27) + chipSize * 1.45})`}>
                  <rect
                    x={-chipW / 2}
                    y={-chipSize * 0.95}
                    width={chipW}
                    height={chipSize * 1.6}
                    rx={chipSize * 0.8}
                    fill="#020617"
                    fillOpacity="0.8"
                    stroke={h.color}
                    strokeWidth="2"
                  />
                  <text y={chipSize * 0.22} textAnchor="middle" fontSize={chipSize} fontWeight="700" fill={h.color} style={{ fontFamily: 'Teko Variable, sans-serif', letterSpacing: '0.06em', textTransform: 'uppercase' }}>
                    {chip}
                  </text>
                </g>
              )}
            </g>
          );
        })}

      {plane && (
        <g pointerEvents="none">
          <line x1={plane.x1} y1={plane.y1} x2={plane.x2} y2={plane.y2} stroke="#fde047" strokeOpacity="0.55" strokeWidth="4" strokeDasharray="4 14" strokeLinecap="round" />
          <g
            transform={`translate(${plane.x1 + (plane.x2 - plane.x1) * plane.t},${plane.y1 + (plane.y2 - plane.y1) * plane.t}) rotate(${(Math.atan2(plane.y2 - plane.y1, plane.x2 - plane.x1) * 180) / Math.PI})`}
          >
            <path d="M28 0 -14 -26 -6 0 -14 26Z" fill="#fde047" stroke="#020617" strokeWidth="3" />
          </g>
        </g>
      )}

      {pos && (
        <g transform={`translate(${pos.x},${pos.y})`} pointerEvents="none">
          <circle r="16" fill="#fde047" className="lms-ping" opacity="0.6" />
          <circle r={compact ? 16 : 11} fill="#fde047" stroke="#020617" strokeWidth="4" />
        </g>
      )}
      {children}
    </svg>
  );
}

export default MapView;
