import assert from 'node:assert/strict';
import { test } from 'node:test';
import { linesIn } from '../support/harness.mjs';
import practice from './decision-outside-domain.mjs';

const HANDLER = 'apps/api/src/inbox/commands/answer-report/answer-report.command-handler.ts';
const at = (text, path = HANDLER) => linesIn(practice, path, text);

test('a refusal by a status compared with a literal is a rule', () => {
  assert.deepEqual(at(`if (report.status === 'answered') throw new AnsweredError();`), [1]);
  assert.deepEqual(at(`if (!OPEN.has(session.state)) {\n  throw new ClosedError();\n}`), [1]);
  assert.deepEqual(at('if (report.isAnswered) throw new AnsweredError();'), []);
});

test('a refusal by a bound on one value is a rule, named here or handed in', () => {
  assert.deepEqual(at('if (image.size > IMAGE_MAX_BYTES) throw new TooLargeError();'), [1]);
  assert.deepEqual(at('if (parent.depth >= limits.maxDepth) throw new DepthError();'), [1]);
});

test('a name for the comparison does not hide it', () => {
  const text = `const isLong = text.length > TEXT_MAX_CHARS;
if (isLong) throw new TooLongError();`;
  assert.deepEqual(at(text), [2]);
});

test('how many rows there may be is left to the write that counts them', () => {
  assert.deepEqual(
    at('if ((await this.runs.count()) >= limits.maxRuns) throw new CapError();'),
    [],
  );
  const text = `const own = await this.accounts.findAllOwn(scope);
if (own.length >= ACCOUNTS_MAX) throw new FullError();`;
  assert.deepEqual(at(text), []);
});

test('what was found, what a write answered and what failed are orchestration', () => {
  assert.deepEqual(at('if (found.isNone()) throw new NotFoundError();'), []);
  assert.deepEqual(at(`if (outcome === 'conflict') throw new VersionConflictError();`), []);
  assert.deepEqual(at('if (failures.length > 0) throw failures[0];'), []);
  assert.deepEqual(at(`if (read.status === 'rejected') throw read.reason;`), []);
  const reads = `const reached = reads.filter((read) => read.status !== 'revoked');
if (reached.length > 0) throw limited[0];`;
  assert.deepEqual(at(reads), []);
});

test('the number a model typed is held to its own bounds', () => {
  assert.deepEqual(at('if (input.limit > SEARCH_LIMIT_MAX) throw new BotToolRefusal();'), []);
});

test('the domain, a repository and a vendor adapter are not read, and a processor is', () => {
  const text = `if (job.status === 'done') throw new DoneError();`;
  assert.deepEqual(at(text, 'apps/api/src/inbox/domain/report.policy.ts'), []);
  assert.deepEqual(at(text, 'apps/api/src/inbox/database/report.repository.ts'), []);
  assert.deepEqual(at(text, 'apps/api/src/inbox/infrastructure/vendor.gateway.ts'), []);
  assert.deepEqual(at(text, 'apps/api/src/inbox/infrastructure/report.processor.ts'), [1]);
});
