import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hitsIn } from '../support/harness.mjs';
import practice from './repeated-limit.mjs';

const SHARED = {
  'packages/shared/package.json': '{ "name": "@oppenheimer/shared" }',
  'packages/shared/src/tasks.ts': [
    'export const TASK_TITLE_MAX = 500;',
    'export const TASK_TITLE_MIN = 3;',
    'export const TASKS_QUERY_MAX = 200;',
    'export const TASK_IMAGE_MAX_BYTES = 5 * 1024 * 1024;',
    'export const TASK_LIMITS = { labels: 20 } as const;',
  ].join('\n'),
  'apps/api/package.json': '{ "dependencies": { "@oppenheimer/shared": "workspace:*" } }',
};
const API = 'apps/api/src/tasks';

/** The hits in one file, beside the shared limits. */
const at = (path, text) => hitsIn(practice, { ...SHARED, [path]: text });

test('a number that a constant holds is a hit on a column, in a CHECK, a decorator and a schema', () => {
  const entity = (length, check) =>
    [
      `@Check('CHK_labels', \`cardinality("labels") <= ${check}\`)`,
      'class TaskOrmEntity {',
      `  @Column({ type: 'varchar', length: ${length} })`,
      '  title!: string;',
      '}',
    ].join('\n');
  const path = `${API}/task.orm-entity.ts`;
  assert.deepEqual(at(path, entity('500', '20')), [`${path}:1`, `${path}:3`]);
  assert.deepEqual(at(path, entity('5 * 100', '30')), [`${path}:3`]);
  assert.deepEqual(at(path, entity('TASK_TITLE_MAX', `\${TASK_LIMITS.labels}`)), []);

  const dto =
    'class TaskDto {\n  @ApiProperty({ maxLength: 500, minLength: 3 })\n  title!: string;\n}';
  assert.deepEqual(at(`${API}/task.dto.ts`, dto), [`${API}/task.dto.ts:2`, `${API}/task.dto.ts:2`]);
  const schema = 'const taskSchema = z.object({ title: z.string().trim().max(500).optional() });';
  assert.deepEqual(at('apps/api/src/bots/task-tools.ts', schema), [
    'apps/api/src/bots/task-tools.ts:1',
  ]);
});

test('the same number about something else is left alone', () => {
  const column = (name) =>
    `class ProjectOrmEntity {\n  @Column({ length: 500 })\n  ${name}!: string;\n}`;
  assert.deepEqual(at('apps/api/src/projects/project.orm-entity.ts', column('title')), []);
  // The class a schema is in says where it is used, not whose field it is.
  const tool =
    'class TaskToolsFactory { search() { return z.object({ query: z.string().max(200) }); } }';
  assert.deepEqual(at(`${API}/task-tools.factory.ts`, tool), []);
  assert.deepEqual(at(`${API}/task-rows.ts`, 'const title = Array.from({ length: 500 });'), []);
  // A floor is not a ceiling.
  const short = 'class TaskOrmEntity {\n  @Column({ length: 3 })\n  title!: string;\n}';
  assert.deepEqual(at(`${API}/task.orm-entity.ts`, short), []);
});

test('a limit of the API is one for the module it is in', () => {
  const NOTE = 'class TaskNoteOrmEntity {\n  @Column({ length: 700 })\n  noteText!: string;\n}';
  const beside = (module) => {
    const path = `apps/api/src/${module}/database/task-note.orm-entity.ts`;
    const limit = { [`${API}/domain/task-note.ts`]: 'export const TASK_NOTE_TEXT_MAX = 700;' };
    return hitsIn(practice, { ...SHARED, ...limit, [path]: NOTE });
  };
  assert.deepEqual(beside('tasks'), [`${API}/database/task-note.orm-entity.ts:2`]);
  assert.deepEqual(beside('hosts'), []);
  assert.deepEqual(beside('tasks/modules/notes'), []);
});

test('a second constant is a hit, unless its name says more or it stands beside the first', () => {
  const path = `${API}/task-text.policy.ts`;
  assert.deepEqual(at(path, 'const TITLE_MAX = 500;'), [`${path}:1`]);
  assert.deepEqual(at(path, 'const TITLE_QUOTE_MAX = 500;'), []);
  const siblings = 'export const FACT_MAX = 500;\nexport const FACTS_MAX = 500;';
  assert.deepEqual(at('packages/shared/src/facts.ts', siblings), []);
});

test('a limit with no name is a hit where one field has it twice', () => {
  const schema = 'packages/shared/src/token.schema.ts';
  const named80 = (owner) => ({
    ...SHARED,
    [schema]: 'export const createTokenSchema = z.object({ name: z.string().min(1).max(80) });',
    [`apps/api/src/${owner}.orm-entity.ts`]: `class ${owner}OrmEntity {\n  @Column({ length: 80 })\n  name!: string;\n}`,
  });
  assert.deepEqual(hitsIn(practice, named80('Token')), [
    'apps/api/src/Token.orm-entity.ts:2',
    `${schema}:1`,
  ]);
  assert.deepEqual(hitsIn(practice, named80('Host')), []);
});

test('a translation that spells a limit out is a hit on its line', () => {
  const path = 'packages/translations/en/validation.json';
  const copy = (text) => at(path, JSON.stringify({ title: { tooLong: text } }, null, 2));
  assert.deepEqual(copy('A title of a task has room for 500 characters'), [`${path}:3`]);
  assert.deepEqual(copy('Enter an amount from 0.01 to 70'), [`${path}:3`]);
  assert.deepEqual(copy('{{name}} is over 5 MB.'), [`${path}:3`]);
  assert.deepEqual(copy('Must be at most {{max}} characters'), []);
  assert.deepEqual(copy('Tasks of the last 20 days'), []);
});
