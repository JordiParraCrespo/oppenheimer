import assert from 'node:assert/strict';
import { test } from 'node:test';
import { linesIn } from '../support/harness.mjs';
import practice from './states-typed-in-sql.mjs';

const REPOSITORY = 'apps/api/src/tasks/database/task.repository.ts';
const at = (text, path = REPOSITORY) => linesIn(practice, path, text);

test('a query that spells out which states count is a hit, once for each group', () => {
  for (const group of [
    `status <> 'done'`,
    `"outcome" != 'pending'`,
    `s."state" NOT IN ('resolved')`,
    `"status" IN ('queued', 'running')`,
    `turn.state in ('in_progress',\n  'requires_action')`,
    `kind <> 'console'`,
  ])
    assert.deepEqual(at(`const sql = \`SELECT 1 FROM task WHERE ${group}\`;`), [1], group);
  const twice = `query.andWhere("task.status <> 'done' AND blocker.state <> 'resolved'");`;
  assert.deepEqual(at(twice), [1, 1]);
});

test('a hole in the text does not hide it', () => {
  const text = `query(\`\${ROWS} WHERE t.status <> 'done' AND "id" = \${id}\`);
query(\`\${ROWS} ORDER BY \${KEY}, "status" IN ('queued', 'running')\`);`;
  assert.deepEqual(at(text), [1, 2]);
});

test('a name for the group in the repository is still a second home for it', () => {
  assert.deepEqual(at(`const LIVE = \`('queued', 'in_progress')\`;`), [1]);
  assert.deepEqual(at(`const LIVE = "('queued', 'in_progress')";`), [1]);
  assert.deepEqual(at(`const NAMES = ['queued', 'in_progress'];`), []);
});

test('a list of states that a query is handed is a hit, found by its name or its place', () => {
  const text = `query.andWhere('turn.status IN (:...live)', { id, live: ['queued', 'running'] });
query.where('s.state = ANY(:open)', { open: ['starting', 'open'] as const });
query(\`\${ROWS} WHERE "outcome" = ANY($2)\`, [id, late ? ['pending', 'expired'] : ['pending']]);
query.where('turn.status NOT IN (:...ended)', { ended: ['done'] });
query('SELECT 1 FROM task WHERE status <> ALL($1)', [['done']]);`;
  assert.deepEqual(at(text), [1, 2, 3, 4, 5]);
});

test('a list with a name in the file is counted where it is written, and once', () => {
  const text = `const LIVE = ['queued', 'running'] as const;
const WHERE = 'status IN (:...live)';
one.where(WHERE, { live: LIVE });
two.where(WHERE, { live: [...LIVE] });`;
  assert.deepEqual(at(text), [1]);
});

// Regression: the finder's words were read only where the list stood inside them.
test("a list with a name in the file is one in a finder's words too", () => {
  const text = `const OPEN: TaskStatus[] = ['todo', 'doing'];
const ENDED = ['done'];
const RESOLVED = ['resolved'];
class TaskRepository {
  private static readonly LIVE = ['queued', 'running'] as const;
  open = () => this.rows.countBy({ projectId, status: In(OPEN) });
  again = () => this.rows.find({ where: { status: In([...OPEN]) } });
  live = () => this.rows.find({ where: { state: In(TaskRepository.LIVE) } });
  going = () => this.rows.find({ where: { status: Not(In(ENDED)) } });
  resolved = () => this.rows.find({ where: { status: In(RESOLVED) } });
  count = (statuses = ['starting', 'open']) => this.rows.countBy({ status: In(statuses) });
}`;
  assert.deepEqual(at(text), [1, 2, 5, 11]);
});

test("a group in a finder's words is a hit", () => {
  for (const finder of [`In(['queued', 'running'])`, `Not('done')`, `Not(In(['done']))`])
    assert.deepEqual(at(`rows.count({ where: { id, status: ${finder} } });`), [1], finder);
  for (const finder of [`In(LIVE)`, `In([...LIVE])`, `In(['done'])`, `Not(IsNull())`, `'done'`])
    assert.deepEqual(at(`rows.count({ where: { id, status: ${finder} } });`), [], finder);
  assert.deepEqual(at(`rows.find({ where: { id: Not('me'), role: In(['user', 'event']) } });`), []);
});

test('a list for another column, or of the one state that is wanted, is no group', () => {
  const text = `query.where('user.locale IN (:...locales)', { locales: ['en', 'es'] });
query.where('task.status IN (:...open)', { open: filter.statuses, order: ['a', 'b'] });
query('SELECT 1 FROM run WHERE outcome = ANY($1) AND name = ANY($2)', [['pending'], ['a', 'b']]);`;
  assert.deepEqual(at(text), []);
});

test('a group that the domain names and the query is handed is none', () => {
  const text = `query.andWhere('turn.status IN (:...ended)', { ended: ENDED_TURN_STATUSES });
query('SELECT 1 FROM task WHERE status = ANY($2)', [id, [...OPEN_TASK_STATUSES]]);
query(\`SELECT 1 FROM task WHERE status <> \${place}\`);
query.andWhere('turn.status NOT IN (:...ended)', { ended: ENDED_TURN_STATUSES });
query('SELECT 1 FROM task WHERE status NOT IN ($2, $3) AND outcome <> ALL($4)', values);`;
  assert.deepEqual(at(text), []);
});

test('one state by its name is what a claim or an answer is about', () => {
  const text = `query("UPDATE bot_turn SET status = 'running' WHERE id = $1 AND status = 'queued'");
query("SELECT count(*) FILTER (WHERE status = 'done') FROM task WHERE status IN ('done')");`;
  assert.deepEqual(at(text), []);
});

test('other columns, an index and code outside the API are left alone', () => {
  assert.deepEqual(at(`const sql = "WHERE locale <> 'en' AND statusText <> 'x'";`), []);
  const index = `@Index('IDX_open', ['id'], { where: "status <> 'done'" }) class TaskOrmEntity {}`;
  assert.deepEqual(at(index, 'apps/api/src/tasks/database/task.orm-entity.ts'), []);
  assert.deepEqual(at(`const sql = "status <> 'done'";`, 'packages/shared/src/task.ts'), []);
});
