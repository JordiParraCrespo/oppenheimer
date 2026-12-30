// Written by scripts/index-files.mjs from assets/ and clips.json. Do not edit.
import { CLIPS_URL, type Mascot, type MascotFiles } from './catalog';

export const MASCOT_FILES: Record<Mascot, MascotFiles> = {
  meitner: {
    face: new URL('../assets/meitner/face.webp', import.meta.url).href,
    still: new URL('../assets/meitner/still.webp', import.meta.url).href,
    clips: {
      idle: `${CLIPS_URL}/meitner/idle.00243ae680.mp4`,
      working: `${CLIPS_URL}/meitner/working.c19cf78acd.mp4`,
      needs: `${CLIPS_URL}/meitner/needs.61f0b38e68.mp4`,
      asleep: `${CLIPS_URL}/meitner/asleep.c20d00dda2.mp4`,
      waking: `${CLIPS_URL}/meitner/waking.501a72dc3b.mp4`,
    },
    faceClips: {
      idle: `${CLIPS_URL}/meitner/idle-face.c2bfb09eea.mp4`,
      working: `${CLIPS_URL}/meitner/working-face.bd484e9afe.mp4`,
      needs: `${CLIPS_URL}/meitner/needs-face.f9fdad80c2.mp4`,
      asleep: `${CLIPS_URL}/meitner/asleep-face.1a90591b96.mp4`,
      waking: `${CLIPS_URL}/meitner/waking-face.916fcbf1b7.mp4`,
    },
  },
  oppie: {
    face: new URL('../assets/oppie/face.webp', import.meta.url).href,
    still: new URL('../assets/oppie/still.webp', import.meta.url).href,
    clips: {
      idle: `${CLIPS_URL}/oppie/idle.e0bb70b343.mp4`,
      working: `${CLIPS_URL}/oppie/working.76346f46a7.mp4`,
      needs: `${CLIPS_URL}/oppie/needs.e9c13cdbb9.mp4`,
      asleep: `${CLIPS_URL}/oppie/asleep.571c9d6e73.mp4`,
      waking: `${CLIPS_URL}/oppie/waking.8b73a77915.mp4`,
    },
    faceClips: {
      idle: `${CLIPS_URL}/oppie/idle-face.a372128d59.mp4`,
      working: `${CLIPS_URL}/oppie/working-face.6101760581.mp4`,
      needs: `${CLIPS_URL}/oppie/needs-face.bb09763643.mp4`,
      asleep: `${CLIPS_URL}/oppie/asleep-face.9ca9640ff0.mp4`,
      waking: `${CLIPS_URL}/oppie/waking-face.26080ebc8a.mp4`,
    },
  },
  albert: {
    face: new URL('../assets/albert/face.webp', import.meta.url).href,
    still: new URL('../assets/albert/still.webp', import.meta.url).href,
    clips: {
      idle: `${CLIPS_URL}/albert/idle.196b1d0493.mp4`,
      working: `${CLIPS_URL}/albert/working.57ded4d9d2.mp4`,
      needs: `${CLIPS_URL}/albert/needs.2a6d7047a1.mp4`,
      asleep: `${CLIPS_URL}/albert/asleep.6362839f21.mp4`,
      waking: `${CLIPS_URL}/albert/waking.607ab3290b.mp4`,
    },
    faceClips: {
      idle: `${CLIPS_URL}/albert/idle-face.71f3ea849a.mp4`,
      working: `${CLIPS_URL}/albert/working-face.97ce2f3d50.mp4`,
      needs: `${CLIPS_URL}/albert/needs-face.55f5563749.mp4`,
      asleep: `${CLIPS_URL}/albert/asleep-face.5ee758c244.mp4`,
      waking: `${CLIPS_URL}/albert/waking-face.def032dea8.mp4`,
    },
  },
  bohr: {
    face: new URL('../assets/bohr/face.webp', import.meta.url).href,
    still: new URL('../assets/bohr/still.webp', import.meta.url).href,
    clips: {
      idle: `${CLIPS_URL}/bohr/idle.42f7b21625.mp4`,
      working: `${CLIPS_URL}/bohr/working.4d1b277322.mp4`,
      needs: `${CLIPS_URL}/bohr/needs.154e85a552.mp4`,
      asleep: `${CLIPS_URL}/bohr/asleep.d96acc4f24.mp4`,
      waking: `${CLIPS_URL}/bohr/waking.22423f681f.mp4`,
    },
    faceClips: {
      idle: `${CLIPS_URL}/bohr/idle-face.873226c8bf.mp4`,
      working: `${CLIPS_URL}/bohr/working-face.274bf18ad8.mp4`,
      needs: `${CLIPS_URL}/bohr/needs-face.e738a44ac6.mp4`,
      asleep: `${CLIPS_URL}/bohr/asleep-face.fcbfc306d7.mp4`,
      waking: `${CLIPS_URL}/bohr/waking-face.818745622c.mp4`,
    },
  },
  curie: {
    face: new URL('../assets/curie/face.webp', import.meta.url).href,
    still: new URL('../assets/curie/still.webp', import.meta.url).href,
    clips: {
      idle: `${CLIPS_URL}/curie/idle.4fc310d7d3.mp4`,
      working: `${CLIPS_URL}/curie/working.1c3630bcba.mp4`,
      needs: `${CLIPS_URL}/curie/needs.e0e0f17450.mp4`,
      asleep: `${CLIPS_URL}/curie/asleep.78c381b1f3.mp4`,
      waking: `${CLIPS_URL}/curie/waking.2733da330d.mp4`,
    },
    faceClips: {
      idle: `${CLIPS_URL}/curie/idle-face.07f8ddeabe.mp4`,
      working: `${CLIPS_URL}/curie/working-face.0d24b92b29.mp4`,
      needs: `${CLIPS_URL}/curie/needs-face.844102d69d.mp4`,
      asleep: `${CLIPS_URL}/curie/asleep-face.70719e3d77.mp4`,
      waking: `${CLIPS_URL}/curie/waking-face.3fa3386679.mp4`,
    },
  },
  noether: {
    face: new URL('../assets/noether/face.webp', import.meta.url).href,
    still: new URL('../assets/noether/still.webp', import.meta.url).href,
    clips: {
      idle: `${CLIPS_URL}/noether/idle.e5c90ca1fe.mp4`,
      working: `${CLIPS_URL}/noether/working.6b8b26131a.mp4`,
      needs: `${CLIPS_URL}/noether/needs.8c5e5f43eb.mp4`,
      asleep: `${CLIPS_URL}/noether/asleep.9c3bf0db15.mp4`,
      waking: `${CLIPS_URL}/noether/waking.5033076549.mp4`,
    },
    faceClips: {
      idle: `${CLIPS_URL}/noether/idle-face.ea0839e608.mp4`,
      working: `${CLIPS_URL}/noether/working-face.6c320abd85.mp4`,
      needs: `${CLIPS_URL}/noether/needs-face.2ef7977025.mp4`,
      asleep: `${CLIPS_URL}/noether/asleep-face.82ac24176c.mp4`,
      waking: `${CLIPS_URL}/noether/waking-face.c942340f77.mp4`,
    },
  },
  feynman: {
    face: new URL('../assets/feynman/face.webp', import.meta.url).href,
    still: new URL('../assets/feynman/still.webp', import.meta.url).href,
    clips: {
      idle: `${CLIPS_URL}/feynman/idle.707dff3918.mp4`,
      working: `${CLIPS_URL}/feynman/working.8510bd6e68.mp4`,
      needs: `${CLIPS_URL}/feynman/needs.32a05dbc92.mp4`,
      asleep: `${CLIPS_URL}/feynman/asleep.a3b7c1dc1f.mp4`,
      waking: `${CLIPS_URL}/feynman/waking.a4ea8b539a.mp4`,
    },
    faceClips: {
      idle: `${CLIPS_URL}/feynman/idle-face.7bbd7f9bd6.mp4`,
      working: `${CLIPS_URL}/feynman/working-face.16ecb2f2aa.mp4`,
      needs: `${CLIPS_URL}/feynman/needs-face.2d2e6d250e.mp4`,
      asleep: `${CLIPS_URL}/feynman/asleep-face.e4fd40fa64.mp4`,
      waking: `${CLIPS_URL}/feynman/waking-face.f9d5dc9fef.mp4`,
    },
  },
  wu: {
    face: new URL('../assets/wu/face.webp', import.meta.url).href,
    still: new URL('../assets/wu/still.webp', import.meta.url).href,
    clips: {
      idle: `${CLIPS_URL}/wu/idle.ca02a9856e.mp4`,
      working: `${CLIPS_URL}/wu/working.613b09fde5.mp4`,
      needs: `${CLIPS_URL}/wu/needs.6ae79a3401.mp4`,
      asleep: `${CLIPS_URL}/wu/asleep.b5dd3a8460.mp4`,
      waking: `${CLIPS_URL}/wu/waking.8fbc60ebb6.mp4`,
    },
    faceClips: {
      idle: `${CLIPS_URL}/wu/idle-face.c0d4f80f60.mp4`,
      working: `${CLIPS_URL}/wu/working-face.2c15db5091.mp4`,
      needs: `${CLIPS_URL}/wu/needs-face.a9164c8f91.mp4`,
      asleep: `${CLIPS_URL}/wu/asleep-face.c368d70466.mp4`,
      waking: `${CLIPS_URL}/wu/waking-face.2d2c5a45ab.mp4`,
    },
  },
};
