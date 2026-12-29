type Shape =
  | 'rect'
  | 'dot'
  | 'glyph'
  | 'ring'
  | 'flash'
  | 'drop'
  | 'screen'
  | 'code'
  | 'saber'
  | 'shuriken'
  | 'reactor';

/** One thing drawn on the canvas, in CSS pixels and seconds. */
export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Pull down, px/s². */
  gravity: number;
  /** How much speed is kept each second (1 keeps all). */
  drag: number;
  /** Seconds left to live, and how many it started with. */
  life: number;
  maxLife: number;
  size: number;
  rotation: number;
  spin: number;
  color: string;
  shape: Shape;
  glyph?: string;
  /** Side to side sway, px; balloons and snow drift. */
  sway?: number;
  /** What it becomes when its life ends: a firework bursts, a bomb explodes, two sabers clash, a wand's spell goes off. */
  becomes?: 'burst' | 'explode' | 'clash' | 'spell';
  /** What it leaves behind as it moves: a rocket's or a ninja's smoke, a dragon's fire, Iron Man's thrust, a wand's sparkles. */
  trail?: 'smoke' | 'fire' | 'thrust' | 'sparkle';
  /** Grows from nothing to its size in its first moments, then beats: the trophy, the big heart. */
  grow?: boolean;
  /** Seconds to wait before it shows and moves. */
  delay: number;
}

export type Random = () => number;

export const CONFETTI_COLORS = [
  '#f43f5e',
  '#f59e0b',
  '#22c55e',
  '#3b82f6',
  '#a855f7',
  '#ec4899',
  '#14b8a6',
];
export const FIRE_COLORS = ['#f97316', '#facc15', '#ef4444', '#fde68a'];
export const SABER_BLUE = '#38bdf8';
export const SABER_RED = '#ef4444';

export function between(random: Random, min: number, max: number): number {
  return min + random() * (max - min);
}

export function pick<T>(random: Random, items: readonly T[]): T {
  return items[Math.floor(random() * items.length)] as T;
}

export function particle(fields: Partial<Particle> & Pick<Particle, 'x' | 'y' | 'life'>): Particle {
  return {
    vx: 0,
    vy: 0,
    gravity: 0,
    drag: 1,
    size: 8,
    rotation: 0,
    spin: 0,
    color: '#ffffff',
    shape: 'dot',
    delay: 0,
    ...fields,
    maxLife: fields.life,
  };
}
