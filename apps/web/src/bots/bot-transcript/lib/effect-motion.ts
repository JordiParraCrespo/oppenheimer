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

const MAGIC_COLORS = ['#a855f7', '#c084fc', '#facc15', '#f0abfc'];

const IRON_COLORS = ['#facc15', '#f59e0b', '#dc2626', '#fde68a'];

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
