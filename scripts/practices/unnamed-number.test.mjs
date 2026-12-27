import assert from 'node:assert/strict';
import { test } from 'node:test';
import { linesIn } from './support/harness.mjs';
import practice from './unnamed-number.mjs';

const at = (text, path = 'apps/api/src/mail/domain/mail.policy.ts') =>
  linesIn(practice, path, text);

test('a size, a cut and a wait written as a bare number are hits', () => {
  assert.deepEqual(
    at('if (secret.length < 32) throw weak();\nconst fits = 8 >= servers.length;'),
    [1, 2],
  );
  assert.deepEqual(
    at('cut(turn.prompt, 300);\nerror.message.slice(0, 500);\nnote.substring(0, 200);'),
    [1, 2, 3],
  );
  assert.deepEqual(
    at('setTimeout(resolve, 1_000);\nawait sleep(2_000);\nuseNow(60_000);'),
    [1, 2, 3],
  );
});

test('a length of time in the middle of a sum is a hit, and one a name holds is not', () => {
  assert.deepEqual(at('const isSoon = at.isBefore(now.add(Duration.days(7)));'), [1]);
  assert.deepEqual(at('const UP_TO = Duration.days(7).toSeconds() + SLACK_SECONDS;'), [1]);
  assert.deepEqual(
    at('const NOTICE_AHEAD = Duration.days(7);\nconst a = now.add(NOTICE_AHEAD);'),
    [],
  );
  assert.deepEqual(at('const config = { ttlSeconds: Duration.days(30).toSeconds() };'), []);
  assert.deepEqual(at('const yesterday = now.subtract(Duration.days(1));'), []);
});

test('a name that only repeats the number, or does not say what it limits, is a hit', () => {
  assert.deepEqual(at('const LIMIT = 20;\nconst SEVEN_DAYS = Duration.days(7);'), [1, 2]);
  assert.deepEqual(
    at('const PREVIEW_CHARS = 300;\nfor (let n = 2; taken.has(n); n++) skip(n);'),
    [],
  );
  assert.deepEqual(at('const first = (rows, max = 5) => rows.slice(0, max);'), []);
});

test('the shape of a thing is not a choice: a version, a digest, a date, a kilobyte', () => {
  assert.deepEqual(at("if (version.split('.').length < 3) return null;"), []);
  assert.deepEqual(at("sha.slice(0, 7);\nhash.digest('hex').slice(0, 32);\niso.slice(0, 10);"), []);
  assert.deepEqual(at('if (file.bytes < 1024) return inBytes(file.bytes);'), []);
  assert.deepEqual(at('setTimeout(focus, 0);\nsetTimeout(measure, 50);'), []);
});

test('a test may write any number', () => {
  assert.deepEqual(at('await sleep(2_000);', 'apps/api/src/mail/__tests__/mail.spec.ts'), []);
});
