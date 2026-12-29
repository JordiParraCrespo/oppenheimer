'use client';

import {
  MASCOT_FILES,
  type MascotMood,
  type Mascot as MascotName,
} from '@oppenheimer/mascots';
import * as React from 'react';

import { cn } from '../lib/utils';

type MoodClips = Partial<Record<MascotMood, string>>;

const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';

function onReducedMotionChange(notify: () => void) {
  const query = globalThis.matchMedia?.(REDUCED_MOTION);
  query?.addEventListener('change', notify);
  return () => query?.removeEventListener('change', notify);
}

/** The moods a small face acts out once and then rests from: a list of them, moving all at once, never does. */
const RESTFUL: ReadonlySet<MascotMood> = new Set(['idle', 'asleep']);
/** How long a face rests, in ms: a different time each, so a list's faces take turns. */
const REST = { least: 6_000, most: 16_000 };

/** Plays the clip again after a rest, unless its face has left the page by then. */
function playAfterRest(clip: HTMLVideoElement) {
  const rest = REST.least + Math.random() * (REST.most - REST.least);
  globalThis.setTimeout(() => {
    // A browser that refuses leaves the last frame, where the loop began.
    if (clip.isConnected) clip.play().catch(() => undefined);
  }, rest);
}

/** Without a way to ask (a server, an old browser) the character stands still. */
const prefersStill = () => globalThis.matchMedia?.(REDUCED_MOTION).matches ?? true;

/**
 * The mood whose clip comes next. A character that was asleep wakes before it
 * does anything else, unless it falls asleep again first; one with no clip for
 * its mood idles.
 */
function nextMood(clips: MoodClips, mood: MascotMood, playing: MascotMood | null, woken: boolean) {
  const waking = playing === 'asleep' || (playing === 'waking' && !woken);
  if (mood !== 'asleep' && waking && clips.waking) return 'waking';
  return clips[mood] ? mood : 'idle';
}

/**
 * MascotFace — a character's face close up: what stands for a bot where its
 * whole body would be a speck (a sidebar row, a tab). It is still, one light
 * picture, unless it is given a `mood`: then it moves as `Mascot` does, on a
 * clip of a few KB. Idle or asleep it moves once and rests a while, so a long
 * list stays calm and costs little; working, or asking for you, it keeps on.
 * It fills its box.
 */
function MascotFace({ name, mood, className }: { name: MascotName; mood?: MascotMood; className?: string }) {
  if (mood) return <Moving slot="mascot-face" name={name} mood={mood} className={className} />;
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
  return <Moving slot="mascot" name={name} mood={mood} className={className} />;
}

function Moving({
  slot,
  name,
  mood,
  className,
}: {
  slot: 'mascot' | 'mascot-face';
  name: MascotName;
  mood: MascotMood;
  className?: string;
}) {
  const still = React.useSyncExternalStore(onReducedMotionChange, prefersStill, () => true);
  const [playing, setPlaying] = React.useState<MascotMood | null>(null);
  const [woken, setWoken] = React.useState(false);
  const files = MASCOT_FILES[name];
  const clips = slot === 'mascot' ? files.clips : files.faceClips;
  const picture = slot === 'mascot' ? files.still : files.face;
  const next = nextMood(clips, mood, playing, woken);
  const rests = (layer: MascotMood) => slot === 'mascot-face' && RESTFUL.has(layer);
  const layers = still ? [] : [...new Set([playing, next])];

  return (
    <span
      data-slot={slot}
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
            loop={layer !== 'waking' && !rests(layer)}
            onPlaying={() => {
              if (layer !== next) return;
              setPlaying(layer);
              if (layer === 'asleep') setWoken(false);
            }}
            onEnded={(event) => {
              if (rests(layer)) playAfterRest(event.currentTarget);
              else setWoken(true);
            }}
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
