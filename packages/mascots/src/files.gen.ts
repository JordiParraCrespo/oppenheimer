// Written by scripts/index-files.mjs from assets/. Do not edit.
import type { Mascot, MascotFiles } from './catalog';

export const MASCOT_FILES: Record<Mascot, MascotFiles> = {
  meitner: {
    face: new URL('../assets/meitner/face.webp', import.meta.url).href,
    still: new URL('../assets/meitner/still.webp', import.meta.url).href,
    clips: {},
  },
  oppie: {
    face: new URL('../assets/oppie/face.webp', import.meta.url).href,
    still: new URL('../assets/oppie/still.webp', import.meta.url).href,
    clips: {},
  },
  albert: {
    face: new URL('../assets/albert/face.webp', import.meta.url).href,
    still: new URL('../assets/albert/still.webp', import.meta.url).href,
    clips: {
      idle: new URL('../assets/albert/idle.mp4', import.meta.url).href,
      working: new URL('../assets/albert/working.mp4', import.meta.url).href,
      needs: new URL('../assets/albert/needs.mp4', import.meta.url).href,
      asleep: new URL('../assets/albert/asleep.mp4', import.meta.url).href,
      waking: new URL('../assets/albert/waking.mp4', import.meta.url).href,
    },
  },
  bohr: {
    face: new URL('../assets/bohr/face.webp', import.meta.url).href,
    still: new URL('../assets/bohr/still.webp', import.meta.url).href,
    clips: {},
  },
  curie: {
    face: new URL('../assets/curie/face.webp', import.meta.url).href,
    still: new URL('../assets/curie/still.webp', import.meta.url).href,
    clips: {
      idle: new URL('../assets/curie/idle.mp4', import.meta.url).href,
      working: new URL('../assets/curie/working.mp4', import.meta.url).href,
      needs: new URL('../assets/curie/needs.mp4', import.meta.url).href,
      asleep: new URL('../assets/curie/asleep.mp4', import.meta.url).href,
      waking: new URL('../assets/curie/waking.mp4', import.meta.url).href,
    },
  },
  noether: {
    face: new URL('../assets/noether/face.webp', import.meta.url).href,
    still: new URL('../assets/noether/still.webp', import.meta.url).href,
    clips: {},
  },
  feynman: {
    face: new URL('../assets/feynman/face.webp', import.meta.url).href,
    still: new URL('../assets/feynman/still.webp', import.meta.url).href,
    clips: {},
  },
  wu: {
    face: new URL('../assets/wu/face.webp', import.meta.url).href,
    still: new URL('../assets/wu/still.webp', import.meta.url).href,
    clips: {},
  },
};
