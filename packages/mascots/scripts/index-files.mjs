/**
 * Writes `src/files.gen.ts` from what `assets/` holds. Every file is a literal
 * `new URL('…', import.meta.url)`: the one form Vite, webpack and Astro all
 * read, so each file is hashed and served without a loader or a plugin.
 *
 *   node scripts/index-files.mjs           # after rendering a clip
 *   node scripts/index-files.mjs --check   # fails when the file is stale
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const output = join(root, 'src', 'files.gen.ts');
const catalog = readFileSync(join(root, 'src', 'catalog.ts'), 'utf8');

/** The quoted names of an `as const` list in `catalog.ts`. */
function listed(name) {
  const body = catalog.match(new RegExp(`export const ${name} = \\[([^\\]]*)\\]`))?.[1];
  if (!body) throw new Error(`catalog.ts has no list called ${name}`);
  return [...body.matchAll(/'([^']+)'/g)].map((match) => match[1]);
}

const url = (mascot, file) => `new URL('../assets/${mascot}/${file}', import.meta.url).href`;

function filesOf(mascot, moods) {
  const missing = ['face.webp', 'still.webp'].filter(
    (file) => !existsSync(join(root, 'assets', mascot, file)),
  );
  if (missing.length > 0) throw new Error(`${mascot} has no ${missing.join(' and no ')}`);
  const holds = (file) => existsSync(join(root, 'assets', mascot, file));
  const uncut = moods.filter((mood) => holds(`${mood}.mp4`) !== holds(`${mood}-face.mp4`));
  if (uncut.length > 0) {
    throw new Error(`${mascot} needs \`render.py faces ${mascot}\`: ${uncut.join(', ')}`);
  }
  const clips = moods.filter((mood) => holds(`${mood}.mp4`));
  return [
    `  ${mascot}: {`,
    `    face: ${url(mascot, 'face.webp')},`,
    `    still: ${url(mascot, 'still.webp')},`,
    '    clips: {',
    ...clips.map((mood) => `      ${mood}: ${url(mascot, `${mood}.mp4`)},`),
    '    },',
    '    faceClips: {',
    ...clips.map((mood) => `      ${mood}: ${url(mascot, `${mood}-face.mp4`)},`),
    '    },',
    '  },',
  ];
}

const mascots = listed('MASCOTS');
const moods = listed('MASCOT_MOODS');
const known = new Set([
  'face.webp',
  'still.webp',
  ...moods.flatMap((mood) => [`${mood}.mp4`, `${mood}-face.mp4`]),
]);
for (const mascot of readdirSync(join(root, 'assets'))) {
  if (!mascots.includes(mascot)) throw new Error(`assets/${mascot} is no character of catalog.ts`);
  const strays = readdirSync(join(root, 'assets', mascot)).filter((file) => !known.has(file));
  if (strays.length > 0) throw new Error(`assets/${mascot} holds ${strays.join(', ')}, no mood's`);
}

const source = [
  '// Written by scripts/index-files.mjs from assets/. Do not edit.',
  "import type { Mascot, MascotFiles } from './catalog';",
  '',
  'export const MASCOT_FILES: Record<Mascot, MascotFiles> = {',
  ...mascots.flatMap((mascot) => filesOf(mascot, moods)),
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
