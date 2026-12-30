import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { MASCOT_FILES, MASCOTS } from '../index';

const bytes = (url: string) => readFileSync(fileURLToPath(url));

/** The most a clip may weigh: a page with a large face loads one. */
const CLIP_MAX_BYTES = 100_000;
/** The most a face's clip may weigh: a list of bots loads one for each character in it. */
const FACE_CLIP_MAX_BYTES = 15_000;

/**
 * Each character is served from the files the catalog names. What breaks this:
 * a render exported in another format or left empty, which a browser draws as
 * nothing, with no error to see.
 */
describe.each(MASCOTS)('the files of %s', (mascot) => {
  const { face, still, clips, faceClips } = MASCOT_FILES[mascot];

  it('has its face and its still, as WebP', () => {
    for (const file of [face, still]) {
      expect(bytes(file).subarray(8, 12).toString('latin1')).toBe('WEBP');
    }
  });

  it('has clips a browser can start before they have loaded whole', () => {
    for (const clip of [...Object.values(clips), ...Object.values(faceClips)]) {
      const file = bytes(clip).toString('latin1');
      expect(file.slice(4, 8)).toBe('ftyp');
      // The index (`moov`) before the frames (`mdat`): ffmpeg's `+faststart`.
      expect(file.indexOf('moov')).toBeLessThan(file.indexOf('mdat'));
    }
  });

  it('has clips light enough for the console, never a large one', () => {
    for (const clip of Object.values(clips)) {
      expect(bytes(clip).length).toBeLessThan(CLIP_MAX_BYTES);
    }
    for (const clip of Object.values(faceClips)) {
      expect(bytes(clip).length).toBeLessThan(FACE_CLIP_MAX_BYTES);
    }
  });
});
