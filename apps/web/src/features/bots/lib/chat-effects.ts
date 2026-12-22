import type { BotMessageEntity } from '@oppenheimer/frontend-consumer';
import {
  CHAT_EFFECT_SEQUENCE_MAX,
  type ChatEffect,
  chatEffectSequence,
  isChatEffect,
} from '@oppenheimer/shared/schemas/chat-effect';
import { Duration } from '@oppenheimer/shared/time';

/**
 * The effects a bot plays over its chat (`play_effect`): which calls are new
 * enough to play, and the particles each one draws on a canvas laid over the
 * whole screen for a few seconds. The look is the console's; the model only
 * names the effect.
 */

/** The tool whose finished calls play one effect. */
const PLAY_EFFECT_TOOL = 'play_effect';
/** The tool whose finished calls play a sequence, one effect after another. */
const PLAY_EFFECTS_TOOL = 'play_effects';

/** One effect a call that ended well plays, by an id unique to it within the call. */
interface PlayedEffect {
  callId: string;
  effect: ChatEffect;
}

/**
 * The effects one finished call plays, in order: `play_effect`'s one, or the
 * sequence `play_effects` names, as the tool reads it (`chatEffectSequence`).
 */
function effectsOfCall(name: string, input: Record<string, unknown>): ChatEffect[] {
  if (name === PLAY_EFFECT_TOOL) return isChatEffect(input.effect) ? [input.effect] : [];
  if (name !== PLAY_EFFECTS_TOOL || !Array.isArray(input.effects)) return [];
  return chatEffectSequence(input.effects);
}

/**
 * The effects the messages hold that have finished and not failed, oldest
 * first. A call still running, refused, or naming an effect this console
 * does not know is left out.
 */
function finishedEffects(messages: readonly BotMessageEntity[]): PlayedEffect[] {
  return messages.flatMap((message) =>
    message.steps.flatMap((step) =>
      step.output === null || step.isError
        ? []
        : effectsOfCall(step.name, step.input).map((effect, index) => ({
            callId: index === 0 ? step.callId : `${step.callId}#${index}`,
            effect,
          })),
    ),
  );
}

/**
 * How long before the chat opened a line may have started and still play its
 * effect: a turn whose activity line began shortly before you opened the chat
 * still plays the effect it ends with, while the older history a scroll up
 * reads never plays. A line older than this plays nothing, the safe way to miss.
 */
export const EFFECT_FRESH_MS = Duration.minutes(2).toMilliseconds();

/**
 * What a chat has accounted for since it opened: every call id already seen,
 * when it opened, and whether it has had its first read made since then.
 */
export interface EffectWatch {
  seen: Set<string>;
  openedAt: number;
  settled: boolean;
}

/** One read of the conversation: when its data was read, and whether a newer read is on its way. */
export interface EffectRead {
  at: number;
  fetching: boolean;
}

/**
 * The effects to play now: those finished since the chat was last read, on a
 * line no older than `EFFECT_FRESH_MS` before the chat opened; `watch` is
 * updated in place. Until the chat has a read made after it opened, every
 * finished call is history and none plays: the cache a chat opens on can be
 * older than its first read, and a call that landed while the chat was closed
 * must not play when that read brings it. A call that lands while the first
 * read is on its way is missed, the safe way to miss.
 */
export function effectsToPlay(
  messages: readonly BotMessageEntity[],
  watch: EffectWatch,
  read: EffectRead,
): ChatEffect[] {
  if (!watch.settled) {
    for (const { callId } of finishedEffects(messages)) watch.seen.add(callId);
    watch.settled = read.at >= watch.openedAt && !read.fetching;
    return [];
  }
  const fresh: ChatEffect[] = [];
  const recent = messages.filter(
    (message) => message.createdAt.getTime() >= watch.openedAt - EFFECT_FRESH_MS,
  );
  for (const { callId, effect } of finishedEffects(recent)) {
    if (watch.seen.has(callId)) continue;
    watch.seen.add(callId);
    fresh.push(effect);
  }
  return fresh;
}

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

type Random = () => number;

const CONFETTI_COLORS = [
  '#f43f5e',
  '#f59e0b',
  '#22c55e',
  '#3b82f6',
  '#a855f7',
  '#ec4899',
  '#14b8a6',
];
const FIRE_COLORS = ['#f97316', '#facc15', '#ef4444', '#fde68a'];
const SABER_BLUE = '#38bdf8';
const SABER_RED = '#ef4444';
const IRON_COLORS = ['#facc15', '#f59e0b', '#dc2626', '#fde68a'];
const MAGIC_COLORS = ['#a855f7', '#c084fc', '#facc15', '#f0abfc'];
const MATRIX_GLYPHS = 'ｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄ0123456789';

function between(random: Random, min: number, max: number): number {
  return min + random() * (max - min);
}

function pick<T>(random: Random, items: readonly T[]): T {
  return items[Math.floor(random() * items.length)] as T;
}

function particle(fields: Partial<Particle> & Pick<Particle, 'x' | 'y' | 'life'>): Particle {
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

/** Confetti thrown up from both bottom corners. */
function confetti(width: number, height: number, random: Random): Particle[] {
  return Array.from({ length: 160 }, (_, index) => {
    const left = index % 2 === 0;
    const angle = between(random, 0.95, 1.35);
    const speed = between(random, height * 0.9, height * 1.6);
    return particle({
      x: left ? 0 : width,
      y: height,
      vx: Math.cos(angle) * speed * (left ? 1 : -1),
      vy: -Math.sin(angle) * speed,
      gravity: 900,
      drag: 0.25,
      life: between(random, 2.4, 3.6),
      size: between(random, 6, 11),
      rotation: random() * Math.PI,
      spin: between(random, -12, 12),
      color: pick(random, CONFETTI_COLORS),
      shape: random() < 0.75 ? 'rect' : 'dot',
      delay: between(random, 0, 0.25),
    });
  });
}

/** Rockets that climb and burst into sparks. */
function fireworks(width: number, height: number, random: Random): Particle[] {
  return Array.from({ length: 6 }, (_, index) =>
    particle({
      x: between(random, width * 0.15, width * 0.85),
      y: height,
      vx: between(random, -60, 60),
      vy: -between(random, height * 0.9, height * 1.2),
      gravity: 600,
      life: between(random, 0.8, 1.1),
      size: 3,
      color: '#fde68a',
      shape: 'dot',
      becomes: 'burst',
      delay: index * 0.35 + between(random, 0, 0.15),
    }),
  );
}

/** Bombs that fall in and explode, each between a third and two thirds of the way down. */
function bombs(width: number, height: number, random: Random): Particle[] {
  const gravity = 1200;
  return Array.from({ length: 4 }, (_, index) => {
    const fall = between(random, height * 0.33, height * 0.66) + 40;
    const speed = between(random, 100, 200);
    // When a fall from rest at `speed` under `gravity` has covered `fall`.
    const life = (-speed + Math.sqrt(speed * speed + 2 * gravity * fall)) / gravity;
    return particle({
      x: between(random, width * 0.15, width * 0.85),
      y: -40,
      vx: between(random, -40, 40),
      vy: speed,
      gravity,
      life,
      size: 44,
      spin: between(random, -4, 4),
      shape: 'glyph',
      glyph: '💣',
      becomes: 'explode',
      delay: index * 0.45,
    });
  });
}

/** Glyphs rising from the bottom (balloons, hearts) or falling from the top (snow). */
function drift(
  width: number,
  height: number,
  random: Random,
  glyphs: readonly string[],
  { count, rising, size }: { count: number; rising: boolean; size: [number, number] },
): Particle[] {
  return Array.from({ length: count }, () =>
    particle({
      x: between(random, 0, width),
      y: rising ? height + 40 : -40,
      vy: (rising ? -1 : 1) * between(random, height * 0.25, height * 0.45),
      life: between(random, 3, 4.2),
      size: between(random, size[0], size[1]),
      sway: between(random, 10, 40),
      rotation: between(random, -0.3, 0.3),
      shape: 'glyph',
      glyph: pick(random, glyphs),
      delay: between(random, 0, 1.4),
    }),
  );
}

/** Glyphs bursting out from the middle: stars, or the hearts of a love attack. */
function fromTheMiddle(
  width: number,
  height: number,
  random: Random,
  glyphs: readonly string[],
  { count, size }: { count: number; size: [number, number] },
): Particle[] {
  return Array.from({ length: count }, () => {
    const angle = random() * Math.PI * 2;
    const speed = between(random, 200, 700);
    return particle({
      x: width / 2,
      y: height / 2,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      gravity: 150,
      drag: 0.35,
      life: between(random, 1.6, 2.6),
      size: between(random, size[0], size[1]),
      spin: between(random, -3, 3),
      shape: 'glyph',
      glyph: pick(random, glyphs),
      delay: between(random, 0, 0.2),
    });
  });
}

/** One glyph that grows in the middle and beats, for a trophy or a big heart. */
function centrepiece(width: number, height: number, glyph: string, size: number): Particle {
  return particle({
    x: width / 2,
    y: height / 2,
    life: 2.4,
    size,
    shape: 'glyph',
    glyph,
    grow: true,
  });
}

/** Rain slanting down, with two flashes of lightning. */
function rain(width: number, height: number, random: Random): Particle[] {
  const drops = Array.from({ length: 220 }, () =>
    particle({
      x: between(random, -width * 0.1, width * 1.1),
      y: between(random, -height * 0.6, -10),
      vx: -height * 0.25,
      vy: between(random, height * 1.3, height * 1.8),
      life: between(random, 1, 1.6),
      size: between(random, 14, 26),
      color: '#60a5fa',
      shape: 'drop',
      delay: between(random, 0, 2),
    }),
  );
  const lightning = [0.6, 1.9].map((delay) =>
    particle({ x: 0, y: 0, life: 0.22, color: '#e0f2fe', shape: 'screen', delay }),
  );
  return [...drops, ...lightning];
}

/** A rocket from the bottom left to the top right, smoke behind it. */
function rocket(width: number, height: number): Particle[] {
  const life = 1.6;
  return [
    particle({
      x: -40,
      y: height + 40,
      vx: (width + 80) / life,
      vy: -(height + 80) / life,
      life,
      size: 64,
      shape: 'glyph',
      glyph: '🚀',
      trail: 'smoke',
    }),
  ];
}

/** Money raining down, spinning. */
function money(width: number, height: number, random: Random): Particle[] {
  return drift(width, height, random, ['💸', '💵', '💰', '🪙'], {
    count: 46,
    rising: false,
    size: [26, 44],
  }).map((note) => ({ ...note, spin: between(random, -2, 2), vy: note.vy * 1.6 }));
}

/** A trophy that grows in the middle, stars bursting around it. */
function trophy(width: number, height: number, random: Random): Particle[] {
  return [
    centrepiece(width, height, '🏆', 120),
    ...fromTheMiddle(width, height, random, ['⭐', '✨'], { count: 36, size: [14, 26] }).map(
      (star) => ({ ...star, delay: star.delay + 0.35 }),
    ),
  ];
}

/** Columns of green characters falling, as code rains in a terminal. */
function matrix(width: number, height: number, random: Random): Particle[] {
  // Columns widen past 20px on a wide screen, so a 4K display draws as many characters as a laptop.
  const step = Math.max(20, width / 80);
  const columns = Math.ceil(width / step);
  const rows = Math.ceil(height / step);
  return Array.from({ length: columns }).flatMap((_, column) => {
    if (random() < 0.45) return [];
    const start = between(random, 0, 1.6);
    const length = Math.min(rows, Math.floor(between(random, 8, 28)));
    const from = Math.floor(between(random, 0, Math.max(1, rows - length)));
    return Array.from({ length }, (_, row) =>
      particle({
        x: column * step + step / 2,
        y: (from + row) * step,
        life: 1.1,
        size: 16,
        color: '#22c55e',
        shape: 'code',
        glyph: pick(random, [...MATRIX_GLYPHS]),
        delay: start + row * 0.06,
      }),
    );
  });
}

/** Two lightsabers, blue from the left and red from the right, spinning in to clash in the middle. */
function jedi(width: number, height: number): Particle[] {
  const life = 1.1;
  const y = height * 0.5;
  return [SABER_BLUE, SABER_RED].map((color, index) => {
    const left = index === 0;
    return particle({
      x: left ? -120 : width + 120,
      y,
      vx: ((width / 2 + 120) / life) * (left ? 1 : -1),
      life,
      size: Math.min(220, width * 0.18),
      rotation: left ? -Math.PI / 4 : (-3 * Math.PI) / 4,
      spin: left ? 5.2 : -5.2,
      color,
      shape: 'saber',
      becomes: index === 0 ? 'clash' : undefined,
    });
  });
}

/** Iron Man's arc reactor lighting up in the middle, then a mechanical arm flying left to right on gold thrust. */
function ironman(width: number, height: number, random: Random): Particle[] {
  const flight = 1.5;
  return [
    particle({
      x: width / 2,
      y: height / 2,
      life: 1.6,
      size: 90,
      color: '#7dd3fc',
      shape: 'reactor',
    }),
    ...fromTheMiddle(width, height, random, ['⚡'], { count: 18, size: [22, 34] }).map((bolt) => ({
      ...bolt,
      delay: bolt.delay + 0.5,
    })),
    particle({
      x: -60,
      y: height * 0.72,
      vx: (width + 120) / flight,
      vy: -height * 0.3,
      life: flight,
      size: 64,
      shape: 'glyph',
      glyph: '🦾',
      trail: 'thrust',
      delay: 1.2,
    }),
  ];
}

/** A ninja dashing across in a blur of smoke, throwing stars spinning after it. */
function ninja(width: number, height: number, random: Random): Particle[] {
  const dash = 0.9;
  const stars = Array.from({ length: 9 }, (_, index) =>
    particle({
      x: -30,
      y: between(random, height * 0.2, height * 0.85),
      vx: between(random, width * 1.1, width * 1.5),
      life: 1.1,
      size: between(random, 22, 34),
      spin: 22,
      color: '#9ca3af',
      shape: 'shuriken',
      delay: 0.35 + index * 0.12,
    }),
  );
  return [
    particle({
      x: -60,
      y: height * 0.55,
      vx: (width + 120) / dash,
      life: dash,
      size: 72,
      shape: 'glyph',
      glyph: '🥷',
      trail: 'smoke',
    }),
    ...stars,
  ];
}

/**
 * A dragon a third of the screen tall roaring in from the right, flying
 * through the middle breathing a jet of fire ahead of it, embers raining
 * down behind it.
 */
function dragon(width: number, height: number, random: Random): Particle[] {
  const flight = 3.2;
  const size = Math.min(Math.max(height * 0.42, 160), 360);
  const y = height * 0.45;
  const embers = Array.from({ length: 70 }, () =>
    particle({
      x: between(random, 0, width),
      y: between(random, -40, height * 0.3),
      vx: between(random, -60, 20),
      vy: between(random, 40, 140),
      gravity: 120,
      drag: 0.6,
      life: between(random, 1.4, 2.4),
      size: between(random, 3, 8),
      sway: between(random, 4, 14),
      color: pick(random, FIRE_COLORS),
      delay: between(random, 0.5, 2.6),
    }),
  );
  return [
    particle({ x: width, y, life: 0.9, size: height * 0.7, color: '#f97316', shape: 'flash' }),
    particle({
      x: width + size,
      y,
      vx: -(width + size * 2) / flight,
      life: flight,
      size,
      sway: 30,
      shape: 'glyph',
      glyph: '🐉',
      trail: 'fire',
    }),
    ...embers,
  ];
}

/** A wand drawing an arc of sparkles from left to right, its spell going off where it ends. */
function wizard(width: number, height: number): Particle[] {
  const flight = 1.7;
  const rise = height * 0.55;
  return [
    particle({
      x: -40,
      y: height * 0.68,
      vx: (width * 0.75 + 40) / flight,
      vy: -rise,
      // Back to where it started when the flight ends: an arc across the screen.
      gravity: (2 * rise) / flight,
      life: flight,
      size: 56,
      spin: 1.2,
      shape: 'glyph',
      glyph: '🪄',
      trail: 'sparkle',
      becomes: 'spell',
    }),
  ];
}

/** The chef in the middle, dishes thrown up around them, then a chef's kiss. */
function chef(width: number, height: number, random: Random): Particle[] {
  const dishes = fromTheMiddle(
    width,
    height,
    random,
    ['🍕', '🍝', '🥐', '🍳', '🧁', '🍣', '🥖', '🍔', '🌮'],
    { count: 34, size: [26, 42] },
  ).map((dish) => ({ ...dish, vy: dish.vy - 380, gravity: 700, delay: dish.delay + 0.3 }));
  return [
    centrepiece(width, height, '🧑‍🍳', 120),
    ...dishes,
    { ...centrepiece(width, height * 0.62, '🤌', 90), delay: 1.6, life: 1.4, maxLife: 1.4 },
  ];
}

/** The particles an effect starts with, on a screen `width` by `height`. */
export function startEffect(
  effect: ChatEffect,
  width: number,
  height: number,
  random: Random = Math.random,
): Particle[] {
  switch (effect) {
    case 'confetti':
      return confetti(width, height, random);
    case 'fireworks':
      return fireworks(width, height, random);
    case 'bombs':
      return bombs(width, height, random);
    case 'balloons':
      return drift(width, height, random, ['🎈'], { count: 24, rising: true, size: [36, 56] });
    case 'hearts':
      return drift(width, height, random, ['❤️', '💖', '💕', '💗'], {
        count: 36,
        rising: true,
        size: [22, 40],
      });
    case 'snow':
      return drift(width, height, random, ['❄️', '❅', '❆'], {
        count: 60,
        rising: false,
        size: [14, 28],
      });
    case 'stars':
      return fromTheMiddle(width, height, random, ['⭐', '✨', '🌟'], {
        count: 60,
        size: [16, 30],
      });
    case 'rain':
      return rain(width, height, random);
    case 'rocket':
      return rocket(width, height);
    case 'money':
      return money(width, height, random);
    case 'trophy':
      return trophy(width, height, random);
    case 'matrix':
      return matrix(width, height, random);
    case 'jedi':
      return jedi(width, height);
    case 'ironman':
      return ironman(width, height, random);
    case 'ninja':
      return ninja(width, height, random);
    case 'dragon':
      return dragon(width, height, random);
    case 'wizard':
      return wizard(width, height);
    case 'chef':
      return chef(width, height, random);
    case 'love':
      return [
        centrepiece(width, height, '❤️', 140),
        ...fromTheMiddle(width, height, random, ['❤️', '💖', '💕', '💗', '😍'], {
          count: 90,
          size: [20, 42],
        }),
      ];
  }
}

/** The sparks a rocket bursts into. */
function burst(from: Particle, random: Random): Particle[] {
  const color = pick(random, CONFETTI_COLORS);
  return Array.from({ length: 70 }, () => {
    const angle = random() * Math.PI * 2;
    const speed = between(random, 80, 360);
    return particle({
      x: from.x,
      y: from.y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      gravity: 220,
      drag: 0.3,
      life: between(random, 0.9, 1.6),
      size: between(random, 2, 3.5),
      color: random() < 0.15 ? '#ffffff' : color,
      shape: 'dot',
    });
  });
}

/** A puff of smoke left behind a rocket. */
function smoke(from: Particle, random: Random): Particle {
  return particle({
    x: from.x - 18 + between(random, -6, 6),
    y: from.y + 18 + between(random, -6, 6),
    vx: between(random, -20, 20),
    vy: between(random, -30, 10),
    drag: 0.5,
    life: between(random, 0.6, 1.1),
    size: between(random, 10, 22),
    color: 'rgba(156, 163, 175, 0.5)',
    shape: 'dot',
  });
}

/** Fire a dragon breathes ahead of it, as wide as the dragon is big, falling away as it cools. */
function fire(from: Particle, random: Random): Particle {
  const scale = from.size / 96;
  return particle({
    x: from.x - from.size * 0.38,
    y: from.y - from.size * 0.12,
    vx: between(random, -900, -420) * scale,
    vy: between(random, -90, 140) * scale,
    drag: 0.35,
    life: between(random, 0.5, 1),
    size: between(random, 8, 22) * scale,
    color: pick(random, FIRE_COLORS),
    shape: 'dot',
  });
}

/** Gold and red thrust under a flying arm, the way Iron Man's boots burn. */
function thrust(from: Particle, random: Random): Particle {
  return particle({
    x: from.x - 22 + between(random, -5, 5),
    y: from.y + 22 + between(random, -5, 5),
    vx: between(random, -120, -40),
    vy: between(random, 30, 120),
    drag: 0.3,
    life: between(random, 0.3, 0.6),
    size: between(random, 5, 12),
    color: pick(random, IRON_COLORS),
    shape: 'dot',
  });
}

/** A sparkle a wand leaves in the air behind it. */
function sparkle(from: Particle, random: Random): Particle {
  const glyph = random() < 0.3;
  return particle({
    x: from.x - 14 + between(random, -8, 8),
    y: from.y + 14 + between(random, -8, 8),
    vx: between(random, -40, 40),
    vy: between(random, -40, 60),
    gravity: 60,
    life: between(random, 0.6, 1.2),
    size: glyph ? between(random, 12, 20) : between(random, 3, 6),
    color: pick(random, MAGIC_COLORS),
    shape: glyph ? 'glyph' : 'dot',
    glyph: glyph ? '✨' : undefined,
  });
}

/** Two sabers meeting: a white flash, a blue ring, sparks flying. */
function clash(from: Particle, random: Random): Particle[] {
  const sparks = Array.from({ length: 60 }, () => {
    const angle = random() * Math.PI * 2;
    const speed = between(random, 120, 520);
    return particle({
      x: from.x,
      y: from.y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      gravity: 500,
      drag: 0.25,
      life: between(random, 0.5, 1.1),
      size: between(random, 2, 4),
      color: pick(random, ['#ffffff', '#fde68a', SABER_BLUE, SABER_RED]),
      shape: 'dot',
    });
  });
  return [
    particle({ x: from.x, y: from.y, life: 0.4, size: 200, color: '#e0f2fe', shape: 'flash' }),
    particle({ x: from.x, y: from.y, life: 0.7, size: 240, color: SABER_BLUE, shape: 'ring' }),
    ...sparks,
  ];
}

/** A wand's spell going off: stars and a crystal ball bursting where it ended. */
function spell(from: Particle, random: Random): Particle[] {
  const stars = Array.from({ length: 40 }, () => {
    const angle = random() * Math.PI * 2;
    const speed = between(random, 120, 480);
    return particle({
      x: from.x,
      y: from.y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      gravity: 120,
      drag: 0.35,
      life: between(random, 0.9, 1.6),
      size: between(random, 14, 26),
      spin: between(random, -3, 3),
      shape: 'glyph',
      glyph: pick(random, ['✨', '⭐', '🌟', '💫']),
    });
  });
  return [
    particle({ x: from.x, y: from.y, life: 0.5, size: 180, color: '#e9d5ff', shape: 'flash' }),
    particle({
      x: from.x,
      y: from.y,
      life: 1.6,
      size: 64,
      shape: 'glyph',
      glyph: '🔮',
      grow: true,
    }),
    ...stars,
  ];
}

/** A bomb's explosion: a flash, a shock ring, fire and debris. */
function explode(from: Particle, random: Random): Particle[] {
  const debris = Array.from({ length: 55 }, () => {
    const angle = random() * Math.PI * 2;
    const speed = between(random, 150, 620);
    return particle({
      x: from.x,
      y: from.y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 120,
      gravity: 700,
      drag: 0.2,
      life: between(random, 0.6, 1.3),
      size: between(random, 2.5, 6),
      color: pick(random, FIRE_COLORS),
      shape: random() < 0.3 ? 'rect' : 'dot',
      spin: between(random, -10, 10),
    });
  });
  return [
    particle({ x: from.x, y: from.y, life: 0.35, size: 160, color: '#fff7ed', shape: 'flash' }),
    particle({ x: from.x, y: from.y, life: 0.6, size: 220, color: '#f97316', shape: 'ring' }),
    particle({ x: from.x, y: from.y, life: 0.7, size: 72, shape: 'glyph', glyph: '💥' }),
    ...debris,
  ];
}

/**
 * The particles `dt` seconds on: each moved, those whose life ended dropped,
 * and what a rocket or a bomb becomes put in its place.
 */
export function stepParticles(
  particles: readonly Particle[],
  dt: number,
  random: Random = Math.random,
): Particle[] {
  const next: Particle[] = [];
  for (const current of particles) {
    if (current.delay > 0) {
      next.push({ ...current, delay: current.delay - dt });
      continue;
    }
    const life = current.life - dt;
    if (life <= 0) {
      if (current.becomes === 'burst') next.push(...burst(current, random));
      if (current.becomes === 'explode') next.push(...explode(current, random));
      if (current.becomes === 'clash') next.push(...clash(current, random));
      if (current.becomes === 'spell') next.push(...spell(current, random));
      continue;
    }
    if (dt > 0) {
      if (current.trail === 'smoke') next.push(smoke(current, random));
      if (current.trail === 'fire') {
        for (let flame = 0; flame < 4; flame += 1) next.push(fire(current, random));
      }
      if (current.trail === 'thrust') next.push(thrust(current, random));
      if (current.trail === 'sparkle') next.push(sparkle(current, random));
    }
    const keep = current.drag ** dt;
    const vx = current.vx * keep;
    const vy = current.vy * keep + current.gravity * dt;
    next.push({
      ...current,
      life,
      vx,
      vy,
      x: current.x + vx * dt,
      y: current.y + vy * dt,
      rotation: current.rotation + current.spin * dt,
    });
  }
  return next;
}

/** How opaque a particle is: full through most of its life, fading out at the end. */
function alphaOf(item: Particle): number {
  const left = item.life / item.maxLife;
  return Math.min(1, left * 3);
}

function draw(context: CanvasRenderingContext2D, item: Particle, time: number): void {
  if (item.delay > 0) return;
  const age = 1 - item.life / item.maxLife;
  context.save();
  context.globalAlpha = alphaOf(item);
  const sway = item.sway ? Math.sin(time * 2 + item.x) * item.sway : 0;
  context.translate(item.x + sway, item.y);
  context.rotate(item.rotation);
  switch (item.shape) {
    case 'rect':
      context.fillStyle = item.color;
      // Confetti flutters: its height swings as it turns.
      context.fillRect(
        -item.size / 2,
        -item.size / 4,
        item.size,
        (item.size / 2) * Math.cos(item.rotation * 2),
      );
      break;
    case 'dot':
      context.fillStyle = item.color;
      context.beginPath();
      context.arc(0, 0, item.size / 2, 0, Math.PI * 2);
      context.fill();
      break;
    case 'glyph': {
      // A centrepiece pops in over its first fifth, overshooting, then beats.
      const scale = item.grow
        ? Math.min(1, age * 5) * (1 + 0.15 * Math.sin(Math.min(1, age * 5) * Math.PI)) +
          (age > 0.2 ? 0.06 * Math.sin(time * 12) : 0)
        : 1;
      context.font = `${item.size * scale}px system-ui, "Apple Color Emoji", "Segoe UI Emoji", sans-serif`;
      context.textAlign = 'center';
      context.textBaseline = 'middle';
      context.fillText(item.glyph ?? '', 0, 0);
      break;
    }
    case 'code':
      // The newest character of a column is the bright head.
      context.fillStyle = age < 0.12 ? '#dcfce7' : item.color;
      context.font = `${item.size}px ui-monospace, SFMono-Regular, Menlo, monospace`;
      context.textAlign = 'center';
      context.textBaseline = 'middle';
      context.fillText(item.glyph ?? '', 0, 0);
      break;
    case 'drop': {
      context.strokeStyle = item.color;
      context.lineWidth = 1.5;
      const length = Math.hypot(item.vx, item.vy) || 1;
      context.beginPath();
      context.moveTo(0, 0);
      context.lineTo((-item.vx / length) * item.size, (-item.vy / length) * item.size);
      context.stroke();
      break;
    }
    case 'screen':
      // Lightning: the whole screen, flashing out.
      context.globalAlpha = 0.45 * (1 - age);
      context.fillStyle = item.color;
      context.fillRect(-item.x, -item.y, context.canvas.width, context.canvas.height);
      break;
    case 'ring':
      context.strokeStyle = item.color;
      context.lineWidth = 6 * (1 - age);
      context.beginPath();
      context.arc(0, 0, item.size * age, 0, Math.PI * 2);
      context.stroke();
      break;
    case 'saber': {
      // A hilt, then a blade of the saber's colour glowing round a white core.
      const blade = item.size;
      context.lineCap = 'round';
      context.shadowColor = item.color;
      context.shadowBlur = 24;
      context.strokeStyle = item.color;
      context.globalAlpha *= 0.5;
      context.lineWidth = 14;
      context.beginPath();
      context.moveTo(0, 0);
      context.lineTo(blade, 0);
      context.stroke();
      context.globalAlpha = alphaOf(item);
      context.lineWidth = 7;
      context.beginPath();
      context.moveTo(0, 0);
      context.lineTo(blade, 0);
      context.stroke();
      context.shadowBlur = 0;
      context.strokeStyle = '#ffffff';
      context.lineWidth = 3;
      context.beginPath();
      context.moveTo(0, 0);
      context.lineTo(blade - 4, 0);
      context.stroke();
      context.lineCap = 'butt';
      context.strokeStyle = '#9ca3af';
      context.lineWidth = 9;
      context.beginPath();
      context.moveTo(-blade * 0.22, 0);
      context.lineTo(0, 0);
      context.stroke();
      break;
    }
    case 'shuriken': {
      // A four-pointed throwing star with a hole in the middle.
      const outer = item.size / 2;
      const inner = outer * 0.32;
      context.fillStyle = item.color;
      context.beginPath();
      for (let point = 0; point < 8; point += 1) {
        const radius = point % 2 === 0 ? outer : inner;
        const angle = (point * Math.PI) / 4;
        context.lineTo(Math.cos(angle) * radius, Math.sin(angle) * radius);
      }
      context.closePath();
      context.fill();
      context.fillStyle = '#1f2937';
      context.beginPath();
      context.arc(0, 0, inner * 0.45, 0, Math.PI * 2);
      context.fill();
      break;
    }
    case 'reactor': {
      // An arc reactor: a glowing core, a ring of cells round it, pulsing as it powers up.
      const power = Math.min(1, age * 4);
      const radius = item.size * power * (1 + 0.05 * Math.sin(time * 18));
      const glow = context.createRadialGradient(0, 0, 0, 0, 0, radius * 2.2);
      glow.addColorStop(0, '#ffffff');
      glow.addColorStop(0.25, item.color);
      glow.addColorStop(1, 'transparent');
      context.fillStyle = glow;
      context.beginPath();
      context.arc(0, 0, radius * 2.2, 0, Math.PI * 2);
      context.fill();
      context.strokeStyle = '#e0f2fe';
      context.lineWidth = 5;
      for (let cell = 0; cell < 10; cell += 1) {
        const angle = (cell * Math.PI) / 5 + time * 1.5;
        context.beginPath();
        context.arc(0, 0, radius, angle, angle + Math.PI / 7);
        context.stroke();
      }
      break;
    }
    case 'flash': {
      const glow = context.createRadialGradient(0, 0, 0, 0, 0, item.size);
      glow.addColorStop(0, item.color);
      glow.addColorStop(1, 'transparent');
      context.globalAlpha = 1 - age;
      context.fillStyle = glow;
      context.beginPath();
      context.arc(0, 0, item.size, 0, Math.PI * 2);
      context.fill();
      break;
    }
  }
  context.restore();
}

/** The longest an effect may run, so a stuck one never stays on screen. */
const EFFECT_MAX_SECONDS = 8;

/**
 * Plays `effect` once on a canvas laid over the whole page, out of reach of
 * the pointer and of screen readers, and removes it when the last particle
 * is gone, calling `onEnd` once either way (at once when nothing can draw).
 * Returns how to stop it early.
 */
export function playChatEffect(
  effect: ChatEffect,
  document: Document,
  onEnd: () => void = () => {},
): () => void {
  const view = document.defaultView;
  if (!view) {
    onEnd();
    return () => {};
  }
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  canvas.dataset.chatEffect = effect;
  Object.assign(canvas.style, {
    position: 'fixed',
    inset: '0',
    width: '100vw',
    height: '100vh',
    pointerEvents: 'none',
    zIndex: '2147483000',
  });
  const width = view.innerWidth;
  const height = view.innerHeight;
  const ratio = view.devicePixelRatio || 1;
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  const context = canvas.getContext('2d');
  if (!context) {
    onEnd();
    return () => {};
  }
  context.scale(ratio, ratio);
  document.body.append(canvas);

  let particles = startEffect(effect, width, height);
  let frame = 0;
  let last: number | null = null;
  let elapsed = 0;
  let ended = false;
  const stop = () => {
    if (ended) return;
    ended = true;
    view.cancelAnimationFrame(frame);
    canvas.remove();
    // A full-screen backing store at the display's density: give it back now.
    canvas.width = 0;
    canvas.height = 0;
    onEnd();
  };
  const tick = (now: number) => {
    // A tab in the background pauses frames: never step more than a frame's worth at once.
    const dt = last === null ? 0 : Math.min(0.05, (now - last) / 1000);
    last = now;
    elapsed += dt;
    particles = stepParticles(particles, dt);
    context.clearRect(0, 0, width, height);
    for (const item of particles) draw(context, item, elapsed);
    if (particles.length === 0 || elapsed > EFFECT_MAX_SECONDS) {
      stop();
      return;
    }
    frame = view.requestAnimationFrame(tick);
  };
  frame = view.requestAnimationFrame(tick);
  return stop;
}

/** The pause between two effects of a queue, so one has left before the next starts. */
export const EFFECT_GAP_MS = 300;

/** What an effect queue plays with; the browser's by default, a test's in a spec. */
export interface EffectQueueDeps {
  /** Starts `effect`, calling `onEnd` once when it is gone; returns how to stop it early. */
  play: (effect: ChatEffect, onEnd: () => void) => () => void;
  /** Whether the reader asked to reduce motion, read before each effect starts. */
  reducedMotion: () => boolean;
  setTimer: (run: () => void, ms: number) => unknown;
  clearTimer: (timer: unknown) => void;
}

/** Plays effects one at a time, in the order they came, until cancelled. */
export interface EffectQueue {
  /** Adds effects behind those waiting; past `CHAT_EFFECT_SEQUENCE_MAX` waiting, the rest are dropped. */
  add: (effects: readonly ChatEffect[]) => void;
  /** Stops the effect on screen and drops every one waiting, with its timer. */
  cancel: () => void;
}

/**
 * A queue that never plays two effects at once: the next starts
 * `EFFECT_GAP_MS` after the last one ends. It holds at most
 * `CHAT_EFFECT_SEQUENCE_MAX` waiting, so no turn can line up a show without
 * end, and nothing starts for a reader who asks to reduce motion, even mid-sequence.
 */
export function createEffectQueue(deps: EffectQueueDeps): EffectQueue {
  const waiting: ChatEffect[] = [];
  let stopCurrent: (() => void) | null = null;
  let timer: unknown = null;
  // Bumped on cancel, so an effect stopped by it does not start the next one.
  let generation = 0;

  const next = () => {
    timer = null;
    if (stopCurrent || waiting.length === 0) return;
    if (deps.reducedMotion()) {
      waiting.length = 0;
      return;
    }
    const effect = waiting.shift() as ChatEffect;
    const mine = generation;
    let ended = false;
    const stop = deps.play(effect, () => {
      if (ended) return;
      ended = true;
      if (mine !== generation) return;
      stopCurrent = null;
      if (waiting.length > 0) timer = deps.setTimer(next, EFFECT_GAP_MS);
    });
    if (!ended) stopCurrent = stop;
  };

  return {
    add(effects) {
      const room = CHAT_EFFECT_SEQUENCE_MAX - waiting.length;
      if (room <= 0 || effects.length === 0) return;
      waiting.push(...effects.slice(0, room));
      if (!stopCurrent && timer === null) next();
    },
    cancel() {
      generation += 1;
      waiting.length = 0;
      if (timer !== null) deps.clearTimer(timer);
      timer = null;
      const stop = stopCurrent;
      stopCurrent = null;
      stop?.();
    },
  };
}
