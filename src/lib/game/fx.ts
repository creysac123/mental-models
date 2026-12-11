/**
 * Visual celebration helpers. canvas-confetti (ISC) is loaded lazily the first
 * time it's needed, and skipped entirely for reduced-motion users.
 */

const BRAND = ['#cf8443', '#e0a44c', '#f4d9a8', '#2f7d4f', '#b96c2c'];

export function reducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

type ConfettiFn = (opts: Record<string, unknown>) => unknown;
let confettiPromise: Promise<ConfettiFn> | null = null;

function load() {
  confettiPromise ??= import('canvas-confetti').then((m) => (m.default ?? m) as unknown as ConfettiFn);
  return confettiPromise;
}

export function burst(kind: 'small' | 'big' | 'side' = 'small', origin?: { x: number; y: number }): void {
  if (typeof window === 'undefined' || reducedMotion()) return;
  load()
    .then((confetti) => {
      if (kind === 'small') {
        confetti({ particleCount: 40, spread: 55, startVelocity: 28, scalar: 0.8, colors: BRAND, origin: origin ?? { y: 0.7 }, zIndex: 200 });
      } else if (kind === 'side') {
        confetti({ particleCount: 60, angle: 60, spread: 60, origin: { x: 0, y: 0.75 }, colors: BRAND, zIndex: 200 });
        confetti({ particleCount: 60, angle: 120, spread: 60, origin: { x: 1, y: 0.75 }, colors: BRAND, zIndex: 200 });
      } else {
        const end = Date.now() + 900;
        const frame = () => {
          confetti({ particleCount: 7, angle: 60, spread: 70, origin: { x: 0 }, colors: BRAND, zIndex: 200 });
          confetti({ particleCount: 7, angle: 120, spread: 70, origin: { x: 1 }, colors: BRAND, zIndex: 200 });
          if (Date.now() < end) requestAnimationFrame(frame);
        };
        frame();
      }
    })
    .catch(() => {});
}

/** Origin (0–1 viewport fractions) for confetti at an element. */
export function originOf(el: Element | null): { x: number; y: number } | undefined {
  if (!el) return undefined;
  const r = el.getBoundingClientRect();
  return { x: (r.left + r.width / 2) / window.innerWidth, y: (r.top + r.height / 2) / window.innerHeight };
}
