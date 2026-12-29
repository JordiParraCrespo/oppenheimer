'use client';

import {
  MASCOT_FILES,
  type MascotMood,
  type Mascot as MascotName,
} from '@oppenheimer/mascots';
import * as React from 'react';

import { cn } from '../lib/utils';

const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';

function onReducedMotionChange(notify: () => void) {
  const query = globalThis.matchMedia?.(REDUCED_MOTION);
  query?.addEventListener('change', notify);
  return () => query?.removeEventListener('change', notify);
}

/** Without a way to ask (a server, an old browser) the character stands still. */
const prefersStill = () => globalThis.matchMedia?.(REDUCED_MOTION).matches ?? true;

/**
 * The mood whose clip comes next. A character that was asleep wakes before it
 * does anything else, unless it falls asleep again first; one with no clip for
 * its mood idles.
 */
function nextMood(name: MascotName, mood: MascotMood, playing: MascotMood | null, woken: boolean) {
  const { clips } = MASCOT_FILES[name];
  const waking = playing === 'asleep' || (playing === 'waking' && !woken);
  if (mood !== 'asleep' && waking && clips.waking) return 'waking';
  return clips[mood] ? mood : 'idle';
}

/**
 * MascotFace — a character's face close up, still: what stands for a bot where
 * its whole body would be a speck (a sidebar row, a tab). It fills its box.
 */
function MascotFace({ name, className }: { name: MascotName; className?: string }) {
  return (
    <img
      data-slot="mascot-face"
      data-mascot={name}
      src={MASCOT_FILES[name].face}
      alt=""
      draggable={false}
      className={cn('size-full object-cover', className)}
    />
  );
}

/**
 * Mascot — a character of `@oppenheimer/mascots`, whole, doing what `mood`
 * says: a short silent clip that loops. Its still stands there until the first
 * clip plays, and in place of the clips under reduced motion, or when one does
 * not load or the browser will not play it. A change of mood keeps the clip on screen until the next one
 * plays, so nothing blinks; from `asleep` it wakes first. It says nothing to
 * a screen reader: the words beside it do. It fills its box.
 */
function Mascot({
  name,
  mood = 'idle',
  className,
}: {
  name: MascotName;
  mood?: MascotMood;
  className?: string;
}) {
  const still = React.useSyncExternalStore(onReducedMotionChange, prefersStill, () => true);
  const [playing, setPlaying] = React.useState<MascotMood | null>(null);
  const [woken, setWoken] = React.useState(false);
  const { clips, still: picture } = MASCOT_FILES[name];
  const next = nextMood(name, mood, playing, woken);
  const layers = still ? [] : [...new Set([playing, next])];

  return (
    <span
      data-slot="mascot"
      data-mascot={name}
      data-mood={next}
      aria-hidden="true"
      className={cn('relative block size-full', className)}
    >
      <img src={picture} alt="" draggable={false} className="absolute inset-0 size-full object-cover" />
      {layers.map((layer) =>
        layer && clips[layer] ? (
          <video
            key={`${name}-${layer}`}
            src={clips[layer]}
            autoPlay
            muted
            playsInline
            loop={layer !== 'waking'}
            onPlaying={() => {
              if (layer !== next) return;
              setPlaying(layer);
              if (layer === 'asleep') setWoken(false);
            }}
            onEnded={() => setWoken(true)}
            onError={() => {
              if (layer !== next) return;
              // Waking that cannot play is skipped; any other mood shows the still.
              setPlaying(layer === 'waking' ? layer : null);
              setWoken(true);
            }}
            className={cn('absolute inset-0 size-full object-cover', layer !== playing && 'opacity-0')}
          />
        ) : null,
      )}
    </span>
  );
}

export { Mascot, MascotFace };
export type { MascotMood, MascotName };
