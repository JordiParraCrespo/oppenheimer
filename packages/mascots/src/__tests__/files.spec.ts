import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CLIPS_URL } from '../catalog';
import { MASCOT_FILES, MASCOT_MOODS, MASCOTS } from '../index';

/**
 * Each character is served from the files the catalog names. What breaks this:
 * a render exported in another format or left empty, which a browser draws as
 * nothing, with no error to see.
 */
describe.each(MASCOTS)('the files of %s', (mascot) => {
  const { face, still, clips, faceClips } = MASCOT_FILES[mascot];

  it('has its face and its still, as WebP', () => {
    for (const file of [face, still]) {
      const bytes = readFileSync(fileURLToPath(file));
      expect(bytes.subarray(8, 12).toString('latin1')).toBe('WEBP');
    }
  });

  // Breaks when a clip's address loses its hash: it is cached for a year, so a
  // clip rendered again would never reach a browser that has the old one.
  it('has every clip at an address of its own bytes', () => {
    for (const mood of MASCOT_MOODS) {
      const address = (clip: string) =>
        new RegExp(`^${CLIPS_URL}/${mascot}/${clip}\\.[0-9a-f]{10}\\.mp4$`);
      expect(clips[mood]).toMatch(address(mood));
      expect(faceClips[mood]).toMatch(address(`${mood}-face`));
    }
  });
});
