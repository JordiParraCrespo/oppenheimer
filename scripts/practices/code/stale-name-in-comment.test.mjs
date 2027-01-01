import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hitsIn } from '../support/harness.mjs';
import practice from './stale-name-in-comment.mjs';

const PORT = 'apps/api/src/tokens/application/token-notice.port.ts';
const PROCESSOR = 'apps/api/src/tokens/infrastructure/token-expiry.processor.ts';
const LINK = 'apps/runner/internal/link/link.go';

/** The lines hit in the comments of a processor, beside a port called `TokenNoticePort`. */
const said = (...lines) =>
  hitsIn(practice, {
    [PORT]: 'export interface TokenNoticePort {}',
    [PROCESSOR]: lines.join('\n'),
  }).map((hit) => Number(hit.split(':').at(-1)));

test('a class with one of our roles that no code has is a hit; so is anything linked', () => {
  assert.deepEqual(
    said('/** Sends it (`TokenNoticePort`). */', '// Sends it (`NoticePort`).'),
    [2],
  );
  assert.deepEqual(
    said('/** See {@link TokenNoticePort}. */', '/** See {@link sendNotice}. */'),
    [2],
  );
});

test("a library's class, an example, a name of one word and a line of code are let through", () => {
  const passes = ['// Nest reads `AuthGuard`.', '// class ThingEntity {}', '// The `Port`.'];
  assert.deepEqual(said(...passes, "const file = 'token.port.ts';"), []);
});

test('a file with a role in its name is looked up by name, or by as much of its path as is said', () => {
  const there = ['`token-notice.port.ts`', 'application/token-notice.port.ts', PORT];
  assert.deepEqual(said(...there.map((file) => `// The port is ${file}.`)), []);
  const moved = ['`token.port.ts`', 'domain/token-notice.port.ts', 'link_sessions.go'];
  assert.deepEqual(said(...moved.map((file) => `// The port is ${file}.`)), [1, 2, 3]);
  const notOurs = ['`*-token.port.ts`', '`src/launch-help.ts` of omp', 'the SDK, `sdk-tools.d.ts`'];
  assert.deepEqual(said(...notOurs.map((file) => `// Read from ${file}.`)), []);
});

test('a name of any kind is a hit once this branch took it out of the code, a word of prose is not', () => {
  const go = '// Close implements pageCutter for a link over bot_turns.\nfunc Close() {}\n';
  const files = (code) => ({ [LINK]: go, [PROCESSOR]: code });
  const was = files("const link: pageCutter = 'bot_turns';");
  assert.deepEqual(hitsIn(practice, files("const table = 'bot_turns';"), was), [`${LINK}:1`]);
  assert.deepEqual(hitsIn(practice, was, was), []);
  assert.deepEqual(hitsIn(practice, files('')), []);
});

test('a name leaves with its file too, whether that was deleted or moved', () => {
  const was = { [LINK]: 'package link\n', [PROCESSOR]: 'export function noticeText() {}' };
  const says = { [LINK]: '// The words are those of noticeText.\npackage link\n' };
  assert.deepEqual(hitsIn(practice, says, was), [`${LINK}:1`]);
  const moved = PROCESSOR.replace('token-expiry', 'token-end');
  const renamed = { ...says, [moved]: 'export function noticeWords() {}' };
  assert.deepEqual(hitsIn(practice, renamed, was), [`${LINK}:1`]);
  assert.deepEqual(hitsIn(practice, { ...says, [moved]: was[PROCESSOR] }, was), []);
});

test('a word that was only in a string names nothing of ours, in Go or in TypeScript', () => {
  const COPY = 'apps/runner/internal/link/copy.go';
  const says = { [LINK]: '// WebRTC, when the sendNotice is there.\npackage link\n' };
  const was = {
    ...says,
    [PROCESSOR]: "sendNotice({ description: 'Typing goes over WebRTC' });",
    [COPY]: 'package link\n\nvar how = "over WebRTC" // the WebRTC of pion\n',
  };
  const now = { ...says, [PROCESSOR]: "const how = 'direct';", [COPY]: 'package link\n' };
  assert.deepEqual(hitsIn(practice, now, { ...was, [LINK]: '' }), [`${LINK}:1`]);
  assert.deepEqual(hitsIn(practice, { ...now, [PROCESSOR]: was[PROCESSOR] }, was), []);
});

test('a name that is right and not ours may say so in its comment', () => {
  const named = { ...practice, id: 'stale-name-in-comment' };
  const was = { [PROCESSOR]: 'const noVNC = await load();' };
  const comment = (why) => ({
    [PROCESSOR]: `/**\n * ${why}\n * The screen is drawn by noVNC.\n */`,
  });
  assert.deepEqual(hitsIn(named, comment('How a screen is shown.'), was), [`${PROCESSOR}:3`]);
  const allowed = 'allow(stale-name-in-comment): noVNC is the project the image is built from';
  assert.deepEqual(hitsIn(named, comment(allowed), was), []);
});
