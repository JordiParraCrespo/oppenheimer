import type { ChatEffect } from '@oppenheimer/shared/schemas/chat-effect';
import {
  between,
  CONFETTI_COLORS,
  FIRE_COLORS,
  type Particle,
  particle,
  pick,
  type Random,
  SABER_BLUE,
  SABER_RED,
} from './effect-particle';

const MATRIX_GLYPHS = 'ｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄ0123456789';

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
