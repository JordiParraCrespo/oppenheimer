import type { ChatEffect } from '@oppenheimer/shared/schemas/chat-effect';
import { stepParticles } from './effect-motion';
import type { Particle } from './effect-particle';
import { startEffect } from './effect-scenes';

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
