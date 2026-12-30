/**
 * Moves clips between `assets/` (where `render.py` writes them, git-ignored) and
 * the bucket the console plays them from.
 *
 *   node scripts/sync-clips.mjs publish [--profile <wrangler profile>]
 *   node scripts/sync-clips.mjs pull
 *   node scripts/sync-clips.mjs check
 *
 * `publish` uploads each clip in `assets/` that `clips.json` does not have yet,
 * records it there and writes `src/files.gen.ts`. A mood the catalog does not list
 * (cooking, today) stays in `assets/`. It never deletes: a console
 * released before still plays the clip it was built with. `pull` brings the
 * published clips to `assets/`, to cut a face again. `check` asks the bucket for
 * every clip and compares its bytes with its hash.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CLIPS_JSON, clipFault, clipKey, hashOf, listed, readClips } from './clips.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const assets = join(root, 'assets');
const catalog = readFileSync(join(root, 'src', 'catalog.ts'), 'utf8');
const base = catalog.match(/CLIPS_URL = '([^']+)'/)?.[1];
if (!base) throw new Error('catalog.ts has no CLIPS_URL');

const moods = listed(catalog, 'MASCOT_MOODS');
const BUCKET = 'oppenheimer-videos';
/** Requests in flight while checking: a proxy in between drops some of eighty. */
const AT_ONCE = 8;
const WRANGLER = 'wrangler@4.147.0';

const published = () =>
  Object.entries(readClips()).flatMap(([mascot, clips]) =>
    Object.entries(clips).map(([clip, hash]) => ({ mascot, clip, hash })),
  );

const rendered = () =>
  readdirSync(assets).flatMap((mascot) =>
    readdirSync(join(assets, mascot))
      .filter((file) => file.endsWith('.mp4'))
      .map((file) => ({
        mascot,
        clip: file.slice(0, -'.mp4'.length),
        path: join(assets, mascot, file),
      })),
  );

async function download({ mascot, clip, hash }) {
  const url = `${base}/${clipKey(mascot, clip, hash)}`;
  const answer = await fetch(url).catch((cause) => {
    throw new Error(`${url} did not answer`, { cause });
  });
  if (!answer.ok) throw new Error(`${url} answered ${answer.status}`);
  const bytes = Buffer.from(await answer.arrayBuffer());
  if (hashOf(bytes) !== hash) throw new Error(`${url} holds other bytes than its name says`);
  return bytes;
}

function publish(profile) {
  const clips = readClips();
  const fresh = rendered()
    .filter(({ clip }) => moods.includes(clip.replace(/-face$/, '')))
    .map((entry) => ({ ...entry, bytes: readFileSync(entry.path) }))
    .map((entry) => ({ ...entry, hash: hashOf(entry.bytes) }))
    .filter(({ mascot, clip, hash }) => clips[mascot]?.[clip] !== hash);
  const faults = fresh.flatMap(({ path, clip, bytes }) => {
    const fault = clipFault(clip, bytes);
    return fault ? [`${path} ${fault}`] : [];
  });
  if (faults.length > 0) throw new Error(faults.join('\n'));

  for (const { mascot, clip, path, hash } of fresh) {
    const key = new URL(`${base}/${clipKey(mascot, clip, hash)}`).pathname.slice(1);
    const put = ['--yes', WRANGLER, 'r2', 'object', 'put', `${BUCKET}/${key}`, '--file', path];
    const headers = [
      '--content-type',
      'video/mp4',
      '--cache-control',
      'public, max-age=31536000, immutable',
    ];
    const login = profile ? ['--profile', profile] : [];
    execFileSync('npx', [...put, '--remote', ...headers, ...login], { stdio: 'inherit' });
    // Recorded one by one, so a run that stops halfway goes on where it was.
    clips[mascot] = { ...clips[mascot], [clip]: hash };
    writeFileSync(CLIPS_JSON, `${JSON.stringify(clips, null, 2)}\n`);
  }
  execFileSync(process.execPath, [join(root, 'scripts', 'index-files.mjs')], { stdio: 'inherit' });
  console.log(`${fresh.length} clips published`);
}

async function pull() {
  for (const entry of published()) {
    const path = join(assets, entry.mascot, `${entry.clip}.mp4`);
    if (existsSync(path)) {
      // It may be a render not published yet, so it is kept; or an old one, so it is said.
      if (hashOf(readFileSync(path)) !== entry.hash)
        console.warn(`kept, not the published one: ${path}`);
      continue;
    }
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, await download(entry));
  }
}

async function check() {
  const clips = published();
  const answers = [];
  for (let from = 0; from < clips.length; from += AT_ONCE) {
    const some = clips.slice(from, from + AT_ONCE);
    answers.push(...(await Promise.allSettled(some.map(download))));
  }
  const failed = answers.filter((answer) => answer.status === 'rejected');
  for (const { reason } of failed) console.error(reason.message);
  if (failed.length > 0) process.exit(1);
  console.log(`${answers.length} clips are in the bucket`);
}

const [command, flag, profile] = process.argv.slice(2);
const usage = 'usage: sync-clips.mjs publish [--profile <name>] | pull | check';
if (flag !== undefined && !(command === 'publish' && flag === '--profile' && profile)) {
  throw new Error(usage);
}
if (command === 'publish') publish(profile);
else if (command === 'pull') await pull();
else if (command === 'check') await check();
else throw new Error(usage);
