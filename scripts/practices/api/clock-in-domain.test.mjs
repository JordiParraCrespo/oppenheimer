import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hitsIn, linesIn } from '../support/harness.mjs';
import practice from './clock-in-domain.mjs';

const TOKEN = 'apps/api/src/tokens/domain/token.entity.ts';
const REMINDER = 'apps/api/src/tokens/application/token-reminder.resolver.ts';
const at = (text, path = TOKEN) => linesIn(practice, path, text);

test('a rule that compares or moves an instant it read itself is a hit', () => {
  assert.deepEqual(at('const isOver = (at: Date) => at <= new Date();'), [1]);
  assert.deepEqual(
    at('const cutoff = () => Time.now().subtract(Duration.days(30)).toDate();'),
    [1],
  );
  assert.deepEqual(
    at('function isOver(at) {\n  const now = Date.now();\n  return at < now;\n}'),
    [2],
  );
  assert.deepEqual(at('const isSlow = (since) => performance.now() - since > SLOW_MS;'), [1]);
  assert.deepEqual(at('const group = (fold) => groupAt({ fold, now: new Date() });'), [1]);
});

test('an instant the caller may leave out is a hit, and so is the call that does', () => {
  const token = `class Token {
    isExpired(now: Date = new Date()) { return this.expiresAt.getTime() <= now.getTime(); }
  }`;
  const reminder = 'if (token.isExpired()) return;\nif (token.isExpired(now)) return;';
  const hits = hitsIn(practice, { [TOKEN]: token, [REMINDER]: reminder });
  assert.deepEqual(hits, [`${REMINDER}:1`, `${TOKEN}:2`]);
  assert.deepEqual(at('const issue = (props) => check(props, props.now ?? new Date());'), [1]);
});

test('a stamp, which only writes down when something happened, is left to clock-not-injected', () => {
  assert.deepEqual(at('class A { rename() { this.setUpdatedAt(new Date()); } }'), []);
  assert.deepEqual(
    at('const made = { createdAt: new Date(), doneAt: isDone ? new Date() : null };'),
    [],
  );
  const revoke = `class A {
    revoke(at: Date = new Date()) { this.props.revokedAt = at; this.setUpdatedAt(at); }
  }`;
  assert.deepEqual(hitsIn(practice, { [TOKEN]: revoke, [REMINDER]: 'token.revoke();' }), []);
});

test('outside the domain the clock is read, once, and passed on', () => {
  assert.deepEqual(
    at('const due = tokens.filter((token) => token.isDue(new Date()));', REMINDER),
    [],
  );
});
