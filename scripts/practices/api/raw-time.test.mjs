import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hitsIn, linesIn } from '../support/harness.mjs';
import practice from './raw-time.mjs';

const POLICY = 'apps/api/src/tokens/domain/expiry.policy.ts';
const SPEC = 'apps/api/src/tokens/__tests__/expiry.policy.spec.ts';
const at = (text, path = POLICY) => linesIn(practice, path, text);

test('an instant worked out by hand is a hit, whatever it was read from', () => {
  assert.deepEqual(at('const due = new Date(Date.now() + 3 * DAY);'), [1]);
  assert.deepEqual(at('const isDue = (now: Date) => at <= now.getTime() - LEAD_MS;'), [1]);
  assert.deepEqual(
    at('const recent = (now: number) => sent.filter((at) => at > now - MINUTE_MS);'),
    [1],
  );
  assert.deepEqual(
    at('const made = new Date((at?.getTime() ?? Date.now()) - lifetime * DAY);'),
    [1],
  );
  assert.deepEqual(at('at.setUTCDate(at.getUTCDate() + 7);'), [1]);
  assert.deepEqual(
    at('const started = Date.now();\nawait run();\nlog(Date.now() - started);'),
    [3],
  );
});

test('a length somebody has to work out is a hit: a product, a unit, an hour or more', () => {
  assert.deepEqual(
    at('const MAX_AGE_SECONDS = 24 * 60 * 60;\nconst WAIT_MS = 5 * 60_000;'),
    [1, 2],
  );
  assert.deepEqual(at('const DAY = 86_400_000;\nconst MINUTE = 60_000;'), [1, 2]);
  assert.deepEqual(at('const lead = Duration.milliseconds(days * 86_400_000);'), [1]);
  assert.deepEqual(at('const config = { ttlSeconds: positiveInt(3_600) };'), [1]);
});

test('a short length whose name says the unit passes, and so do the minutes of a day', () => {
  assert.deepEqual(at('const TIMEOUT_MS = 10_000;\nconst TTL_SECONDS = 900;'), []);
  assert.deepEqual(
    at('class A { @Throttle({ default: { limit: 10, ttl: 60_000 } }) read() {} }'),
    [],
  );
  assert.deepEqual(at('const lastMinute = 24 * 60 - 1;'), []);
});

test('an instant that is read, compared or put in a protocol’s seconds passes', () => {
  assert.deepEqual(at('const isOver = expiresAt.getTime() <= Date.now();'), []);
  assert.deepEqual(at('if (now - entry.at < this.options.limit) return entry;'), []);
  assert.deepEqual(at('const updated = new Date(answer.updated_unix * 1000);'), []);
  assert.deepEqual(
    at('const now = Math.floor(Date.now() / 1000);\nconst exp = now + TTL_SECONDS;'),
    [],
  );
  assert.deepEqual(at('const took = performance.now() - started;'), []);
});

test('an order between two instants passes, and so does the start of a week', () => {
  assert.deepEqual(at('rows.sort((a, b) => (a.at?.getTime() ?? 0) - (b.at?.getTime() ?? 0));'), []);
  assert.deepEqual(at('dates.toSorted((a, b) => a.getTime() - b.getTime());'), []);
  assert.deepEqual(at('const byAge = (a, b) => a.madeAt.getTime() - b.madeAt.getTime();'), []);
  assert.deepEqual(at('day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7));'), []);
});

test('a spec is held to it too, but may pick any value to try', () => {
  assert.deepEqual(
    at('const DAY = 86_400_000;\nconst due = new Date(NOW.getTime() + DAY);', SPEC),
    [1, 2],
  );
  assert.deepEqual(at('ban({ reason: "abuse", expiresIn: 3600 });', SPEC), []);
});

test('a package that cannot import `Duration` is left alone', () => {
  const pause = (name, dependencies) => ({
    [`packages/backend/${name}/package.json`]: JSON.stringify({ dependencies }),
    [`packages/backend/${name}/src/pause.ts`]: 'const PAUSE_MS = 10 * 60_000;',
  });
  const files = {
    ...pause('core', { '@oppenheimer/shared': 'workspace:*' }),
    ...pause('email', {}),
  };
  assert.deepEqual(hitsIn(practice, files), ['packages/backend/core/src/pause.ts:1']);
});
