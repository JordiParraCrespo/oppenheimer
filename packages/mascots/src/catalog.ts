/** The eight characters, by id: one for each colour a bot can have. */
export const MASCOTS = [
  'meitner',
  'oppie',
  'albert',
  'bohr',
  'curie',
  'noether',
  'feynman',
  'wu',
] as const;
export type Mascot = (typeof MASCOTS)[number];

/**
 * What a character can be doing, one clip each. `waking` plays once, between
 * `asleep` and whatever comes next; the others loop without a seam.
 */
export const MASCOT_MOODS = ['idle', 'working', 'needs', 'asleep', 'waking'] as const;
export type MascotMood = (typeof MASCOT_MOODS)[number];

/**
 * Where the clips are: a public bucket on Cloudflare R2, not this repository.
 * The console's Content-Security-Policy (`apps/web/nginx.conf`) names the host.
 */
export const CLIPS_URL = 'https://videos.oppenheimer.build/mascots';

/** The files of one character. A clip not rendered yet is left out. */
export interface MascotFiles {
  /** Its face close up, 96px square: what a small avatar shows. */
  face: string;
  /** All of it standing still, 256px square: what shows before a clip, or in place of one. */
  still: string;
  /** 256px square, silent, H.264. */
  clips: Partial<Record<MascotMood, string>>;
  /** Its face alone in each of those clips, 64px square: what a sidebar row plays. */
  faceClips: Partial<Record<MascotMood, string>>;
}
