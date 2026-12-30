/**
 * What `clips.json` records: the clips in the bucket, each by the first ten hex
 * characters of its SHA-256. The hash is in the address, so a clip that changes
 * has a new one, and a browser keeps each for good.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

export const CLIPS_JSON = new URL('../clips.json', import.meta.url);

/** The most a clip may weigh: a page with a large face loads one. */
export const CLIP_MAX_BYTES = 100_000;
/** The most a face's clip may weigh: a list of bots loads one for each character in it. */
export const FACE_CLIP_MAX_BYTES = 15_000;

/** By character, then by clip (`idle`, `idle-face`): its hash. */
export const readClips = () => JSON.parse(readFileSync(CLIPS_JSON, 'utf8'));

export const hashOf = (bytes) => createHash('sha256').update(bytes).digest('hex').slice(0, 10);

/** Its address under `CLIPS_URL`. */
export const clipKey = (mascot, clip, hash) => `${mascot}/${clip}.${hash}.mp4`;

/** Why a browser could not play these bytes well, or `null`: said before they are published. */
export function clipFault(clip, bytes) {
  const file = bytes.toString('latin1');
  if (file.slice(4, 8) !== 'ftyp') return 'is no MP4';
  // The index (`moov`) before the frames (`mdat`): ffmpeg's `+faststart`.
  const index = file.indexOf('moov');
  if (index < 0 || index > file.indexOf('mdat')) return 'has its index after its frames';
  const most = clip.endsWith('-face') ? FACE_CLIP_MAX_BYTES : CLIP_MAX_BYTES;
  return bytes.length > most ? `weighs ${bytes.length} bytes, over ${most}` : null;
}

/** The quoted names of an `as const` list in `catalog.ts`. */
export function listed(catalog, name) {
  const body = catalog.match(new RegExp(`export const ${name} = \\[([^\\]]*)\\]`))?.[1];
  if (!body) throw new Error(`catalog.ts has no list called ${name}`);
  return [...body.matchAll(/'([^']+)'/g)].map((match) => match[1]);
}
