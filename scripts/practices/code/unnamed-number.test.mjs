import assert from 'node:assert/strict';
import { test } from 'node:test';
import { linesIn } from '../support/harness.mjs';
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

test('how many rows are read is a hit in the query builder, in SQL and in the cap on what was asked', () => {
  assert.deepEqual(at('rows.take(50);\nrows.limit(50);'), [1, 2]);
  assert.deepEqual(at('rows.limit(PAGE_ROWS).skip(from);\nrows.limit(1);'), []);
  const sql = `query('SELECT 1 FROM run LIMIT 50');
query(\`SELECT 1 FROM run LIMIT 50\`);
query(\`SELECT 1 FROM run LIMIT 50 OFFSET \${from}\`);
query(\`\${WHERE} LIMIT 50 OFFSET \${from}\`);
query(\`\${WHERE} ORDER BY at LIMIT 200\`);
query('… LIMIT 1');
query('… LIMIT $2');`;
  assert.deepEqual(at(sql), [1, 2, 3, 4, 5]);
  assert.deepEqual(
    at('Math.min(limit, 100);\nMath.min(100, input.pageSize);\nMath.min(limit, PAGE_ROWS_MAX);'),
    [1, 2],
  );
  for (const asked of ['count', 'page', 'rows', 'attempt', 'attempts']) {
    assert.deepEqual(at(`Math.min(${asked}, 100);`), [1], asked);
  }
  assert.deepEqual(at('Math.min(100, share);\nMath.max(1, attempts);'), []);
});

test('how many rows are asked for is a hit, and how often a route may be called is not', () => {
  assert.deepEqual(at('rows.find({ where, take: 50 });\nrows.findPage({ limit: 2 });'), [1, 2]);
  for (const chosen of [
    'input.limit ?? 50',
    'input.limit || 50',
    'isShort ? 5 : limit',
    'isShort ? PAGE_ROWS : 50',
    'Math.min(input.limit ?? 40, ROWS_MAX)',
    'Math.max(input.limit ?? 40, ROWS_MIN)',
    '(input.limit ?? 50) + 1',
    '(input.limit ?? 50) as number',
  ]) {
    for (const asked of [
      `rows.find({ take: ${chosen} });`,
      `rows.take(${chosen});`,
      `rows.limit(${chosen});`,
      `const limit = ${chosen};`,
      `this.limit = ${chosen};`,
      `limit ??= ${chosen};`,
      `limit ||= ${chosen};`,
    ])
      assert.deepEqual(at(asked), [1], asked);
  }
  assert.deepEqual(at('const { limit = 50 } = query;\nfind = (limit = 50) => {};'), [1, 2]);
  assert.deepEqual(at('rows.take(limit + 1);\nconst limit = page.limit ?? PAGE_ROWS;'), []);
  for (const path of [
    'packages/backend/ddd/src/base.repository.ts',
    'apps/mcp/src/tools/hosts.tools.ts',
  ])
    assert.deepEqual(at('rows.find({ take: 50 });', path), [1], path);
  assert.deepEqual(at('rows.find({ take: pages === 2 ? all : PAGE_ROWS });'), []);
  assert.deepEqual(at('rows.find({ take: (pages ?? 20) ? all : PAGE_ROWS });'), []);
  assert.deepEqual(at('rows.find({ take: 1 });\nrows.find({ take: PAGE_ROWS, skip: 20 });'), []);
  assert.deepEqual(
    at('class A { @Throttle({ default: { limit: 30, ttl: 60_000 } }) send() {} }'),
    [],
  );
  // `scripts/checks/frontend/structure/list-reads.mjs` asks why this one stays as small.
  const inConsole = 'apps/web/src/bots/bot-chat-body/bot-usage-card/bot-usage-card.tsx';
  assert.deepEqual(at("const WATCHED = { status: 'active', limit: 3 };", inConsole), []);
  assert.deepEqual(at('rows.limit(50);\ntake(rows, 50);', inConsole), [1, 2]);
});

test('a list cut to a round number is a hit, and a part of an id is not', () => {
  assert.deepEqual(at('names.slice(0, 20);\nnames.slice(0, 25);\nnames.slice(0, 30);'), [1, 2, 3]);
  assert.deepEqual(at('hex.slice(17, 20);\nhex.slice(20, 32);\niso.slice(0, 16);'), []);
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
