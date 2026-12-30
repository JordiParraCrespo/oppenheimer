/**
 * Writes `src/files.gen.ts` from what `assets/` holds and what `clips.json` says
 * is in the bucket. A picture is a literal `new URL('…', import.meta.url)`: the
 * one form Vite, webpack and Astro all read, so it is hashed and served without
 * a loader or a plugin. A clip is its address in the bucket.
 *
 *   node scripts/index-files.mjs           # after rendering a picture
 *   node scripts/index-files.mjs --check   # fails when the file is stale
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { clipKey, readClips } from './clips.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const output = join(root, 'src', 'files.gen.ts');
const catalog = readFileSync(join(root, 'src', 'catalog.ts'), 'utf8');

/** The quoted names of an `as const` list in `catalog.ts`. */
function listed(name) {
  const body = catalog.match(new RegExp(`export const ${name} = \\[([^\\]]*)\\]`))?.[1];
  if (!body) throw new Error(`catalog.ts has no list called ${name}`);
  return [...body.matchAll(/'([^']+)'/g)].map((match) => match[1]);
}

const picture = (mascot, file) => `new URL('../assets/${mascot}/${file}', import.meta.url).href`;

function filesOf(mascot, moods, hashes) {
  const missing = ['face.webp', 'still.webp'].filter(
    (file) => !existsSync(join(root, 'assets', mascot, file)),
  );
  if (missing.length > 0) throw new Error(`${mascot} has no ${missing.join(' and no ')}`);
  const uncut = moods.filter((mood) => mood in hashes !== `${mood}-face` in hashes);
  if (uncut.length > 0) {
    throw new Error(`${mascot} needs its clip and its face's both: ${uncut.join(', ')}`);
  }
  const strays = Object.keys(hashes).filter((clip) => !moods.includes(clip.replace(/-face$/, '')));
  if (strays.length > 0)
    throw new Error(`clips.json: ${mascot} has ${strays.join(', ')}, no mood's`);
  const clips = moods.filter((mood) => mood in hashes);
  const url = (clip) => `\`\${CLIPS_URL}/${clipKey(mascot, clip, hashes[clip])}\``;
  return [
    `  ${mascot}: {`,
    `    face: ${picture(mascot, 'face.webp')},`,
    `    still: ${picture(mascot, 'still.webp')},`,
    '    clips: {',
    ...clips.map((mood) => `      ${mood}: ${url(mood)},`),
    '    },',
    '    faceClips: {',
    ...clips.map((mood) => `      ${mood}: ${url(`${mood}-face`)},`),
    '    },',
    '  },',
  ];
}

const mascots = listed('MASCOTS');
const moods = listed('MASCOT_MOODS');
const published = readClips();
for (const mascot of [...readdirSync(join(root, 'assets')), ...Object.keys(published)]) {
  if (!mascots.includes(mascot)) throw new Error(`${mascot} is no character of catalog.ts`);
}

const source = [
  '// Written by scripts/index-files.mjs from assets/ and clips.json. Do not edit.',
  "import { CLIPS_URL, type Mascot, type MascotFiles } from './catalog';",
  '',
  'export const MASCOT_FILES: Record<Mascot, MascotFiles> = {',
  ...mascots.flatMap((mascot) => filesOf(mascot, moods, published[mascot] ?? {})),
  '};',
  '',
].join('\n');

if (process.argv.includes('--check')) {
  if (!existsSync(output) || readFileSync(output, 'utf8') !== source) {
    console.error('src/files.gen.ts is stale: run `pnpm --filter @oppenheimer/mascots generate`.');
    process.exit(1);
  }
} else {
  writeFileSync(output, source);
}
