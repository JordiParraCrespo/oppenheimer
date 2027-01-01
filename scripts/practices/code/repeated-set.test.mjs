import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hitsIn } from '../support/harness.mjs';
import practice from './repeated-set.mjs';

const DEPENDS_ON_SHARED = '{ "dependencies": { "@oppenheimer/shared": "workspace:*" } }';

const CATALOGS = {
  'apps/api/package.json': DEPENDS_ON_SHARED,
  'packages/backend/core/package.json': DEPENDS_ON_SHARED,
  'packages/frontend/consumer/package.json': DEPENDS_ON_SHARED,
  'packages/shared/src/schemas/task.schema.ts': [
    "export const WORK_STAGES = ['todo', 'doing', 'review'] as const;",
    "export const TASK_STATUSES = [...WORK_STAGES, 'done'] as const;",
    "export const TASK_ORIGINS = ['person', 'agent'] as const satisfies readonly string[];",
  ].join('\n'),
  'packages/shared/src/schemas/whatsapp.schema.ts':
    "export const WHATSAPP_CHAT_KINDS = ['direct', 'group'] as const;",
  'packages/shared/src/scopes/definition.ts':
    "export const SCOPE_ACCESS_LEVELS = ['read', 'write'] as const;",
  'packages/shared/src/schemas/session-share.schema.ts':
    "export const SESSION_SHARE_ACCESS = ['read', 'write'] as const;",
  'packages/shared/src/automations/catalog.ts':
    "export const AUTOMATION_HEALTH_STATES = ['never_run', 'ok', 'failing'] as const;",
  'apps/api/src/bots-chat/domain/bot-turn.entity.ts':
    "export const BOT_CONTACT_CHATS = ['direct', 'group'] as const;",
};

const at = (path, text) => hitsIn(practice, { ...CATALOGS, [path]: text });
const TASKS = 'apps/api/src/tasks/tasks.ts';

test('a catalog typed again as a union, a z.enum or a decorator enum is a hit, in any order', () => {
  const type = "export type TaskStatus = 'done' | 'review' | 'doing' | 'todo' | null;";
  assert.deepEqual(at(TASKS, type), [`${TASKS}:1`]);
  const schema = "const taskSchema = z.object({ origin: z.enum(['agent', 'person']) });";
  assert.deepEqual(at(TASKS, schema), [`${TASKS}:1`]);
  const dto =
    "class TaskDto {\n  @ApiProperty({ enum: ['person', 'agent'] })\n  origin!: string;\n}";
  assert.deepEqual(at(TASKS, dto), [`${TASKS}:2`]);
});

test('a long catalog typed again under another name is a hit, unless it is in another order', () => {
  const columns = (list) => `export const COLUMNS = [${list}] as const;`;
  assert.deepEqual(at(TASKS, columns("'todo', 'doing', 'review', 'done'")), [`${TASKS}:1`]);
  assert.deepEqual(at(TASKS, columns("'done', 'review', 'doing', 'todo'")), []);
  assert.deepEqual(at(TASKS, columns("'todo', 'doing', 'review'")), []);
});

test('a set of three that two files type is a hit in both, while no catalog holds it', () => {
  const port = 'apps/api/src/tasks/database/task.repository.port.ts';
  const adapter = 'apps/api/src/tasks/database/task.repository.ts';
  const typed = (files) => hitsIn(practice, { ...CATALOGS, ...files });
  const both = {
    [port]: "claim(id: string): Promise<'claimed' | 'busy' | 'missing'>;",
    [adapter]: "type Claim =\n  | 'busy'\n  | 'claimed'\n  | 'missing';",
  };
  assert.deepEqual(typed(both), [`${port}:1`, `${adapter}:2`]);
  const schema = { [adapter]: "const claim = z.enum(['busy', 'claimed', 'missing']);" };
  assert.deepEqual(typed({ ...both, ...schema }), [`${adapter}:1`]);
  assert.deepEqual(typed({ [port]: both[port] }), []);
  assert.deepEqual(
    typed({ [port]: "type A = 'on' | 'off';", [adapter]: "type B = 'on' | 'off';" }),
    [],
  );
});

test('what only looks like that set in another file is none', () => {
  const claim = { [TASKS]: "type Claim = 'busy' | 'claimed' | 'missing';" };
  const beside = (path, text) => hitsIn(practice, { ...CATALOGS, ...claim, [path]: text });
  const other = 'apps/api/src/tasks/claims.ts';
  assert.deepEqual(beside(other, "/** `'busy' | 'claimed' | 'missing'` */\nconst a = 1;"), []);
  assert.deepEqual(beside(other, "type A = Pick<Row, 'busy' | 'claimed' | 'missing'>;"), []);
  assert.deepEqual(beside(other, "type A = 'busy' | 'claimed' | 'missing' | Other;"), []);
  // The design system takes words as they are to be drawn, and has nowhere to import ours from.
  const chip = 'packages/frontend/design-system/web/src/components/chip.tsx';
  assert.deepEqual(beside(chip, "type Look = 'busy' | 'claimed' | 'missing';"), []);
});

test('a CHECK that lists the catalog is a hit, and one built from it is not', () => {
  const entity = (list) => `@Check('CHK_task_status', \`"status" IN (${list})\`)\nclass TaskOrm {}`;
  assert.deepEqual(at(TASKS, entity("'todo', 'doing', 'review', 'done'")), [`${TASKS}:1`]);
  assert.deepEqual(at(TASKS, entity(`\${sqlList(TASK_STATUSES)}`)), []);
});

test('a CHECK that lists a whole catalog and a value beside it is a hit, and only a CHECK', () => {
  const entity = (list) => `@Check('CHK_task_status', \`"status" IN (${list})\`)\nclass TaskOrm {}`;
  const more = "'todo', 'doing', 'review', 'done', 'dropped'";
  assert.deepEqual(at(TASKS, entity(more)), [`${TASKS}:1`]);
  assert.deepEqual(at(TASKS, `const shown = z.enum([${more}]);`), []);
  // Three words of a longer list are no sign, nor are four in another order.
  assert.deepEqual(at(TASKS, entity("'never_run', 'ok', 'failing', 'paused'")), []);
  assert.deepEqual(at(TASKS, entity("'done', 'todo', 'doing', 'review', 'dropped'")), []);
  assert.deepEqual(at('packages/agents-sdk/src/task.ts', entity(more)), []);
});

test('a tagged union is read across its shapes, unless each shape has one tag', () => {
  const path = 'packages/frontend/consumer/src/modules/automations/automation.entity.ts';
  const several =
    "type Health = { state: 'never_run' | 'ok' } | { state: 'failing'; since: Date };";
  assert.deepEqual(at(path, several), [`${path}:1`]);
  const oneEach =
    "type Task = { origin: 'person'; userId: string } | { origin: 'agent'; id: string };";
  assert.deepEqual(at(TASKS, oneEach), []);
  const derived =
    "type Health = { state: Exclude<HealthState, 'failing'> } | { state: 'failing'; since: Date };";
  assert.deepEqual(at(path, derived), []);
});

test('the same words in another vocabulary are not a copy', () => {
  const upstream = "function storeFailed(action: 'read' | 'write') {}";
  assert.deepEqual(at('packages/backend/core/src/upstream-pause.ts', upstream), []);
  const telegram = "interface TelegramMessage { chatKind: 'direct' | 'group' }";
  assert.deepEqual(at('apps/api/src/telegram/message.types.ts', telegram), []);
  const whatsapp = "interface WhatsappMessage { chatKind: 'direct' | 'group' }";
  const path = 'apps/api/src/whatsapp/message.types.ts';
  assert.deepEqual(at(path, whatsapp), [`${path}:1`]);
  const parameter = (name) =>
    `@ApiQuery({ name: '${name}', enum: ['read', 'write'] })\nclass Find {}`;
  assert.deepEqual(at(TASKS, parameter('scopeAccess')), [`${TASKS}:1`]);
  assert.deepEqual(at(TASKS, parameter('wanted')), []);
});

test('a member no other catalog has is enough, whatever the copy is called', () => {
  const path = 'apps/api/src/analytics/verdict.policy.ts';
  assert.deepEqual(at(path, "type Verdict = 'never_run' | 'ok' | 'failing';"), [`${path}:1`]);
});

test('a part of a catalog, an order of its own and keys to pick are left alone', () => {
  assert.deepEqual(at(TASKS, "function end(status: 'review' | 'done') {}"), []);
  const order = (members) => `const TASK_ORDER: TaskStatus[] = [${members}];`;
  assert.deepEqual(at(TASKS, order("'done', 'review', 'doing', 'todo'")), []);
  assert.deepEqual(at(TASKS, order("'todo', 'doing', 'review', 'done'")), [`${TASKS}:1`]);
  const keys = "type TaskCounts = Pick<Counts, 'todo' | 'doing' | 'review' | 'done'>;";
  assert.deepEqual(at(TASKS, keys), []);
});

test('only a catalog the file can import counts', () => {
  const chat = "const input = z.object({ contactChat: z.enum(['direct', 'group']) });";
  assert.deepEqual(at('apps/api/src/slack/bot-contact.ts', chat), []);
  const path = 'apps/api/src/bots-chat/bot-contact.ts';
  assert.deepEqual(at(path, chat), [`${path}:1`]);
  const alone = { 'packages/agents-sdk/package.json': '{ "name": "@oppenheimer/agents-sdk" }' };
  const task = { 'packages/agents-sdk/src/task.ts': "type TaskOrigin = 'person' | 'agent';" };
  assert.deepEqual(hitsIn(practice, { ...CATALOGS, ...alone, ...task }), []);
});

test('two catalogs in shared may have equal members, and a second one outside it may not', () => {
  assert.deepEqual(hitsIn(practice, CATALOGS), []);
  const second = "export const TASK_STATES = ['todo', 'doing', 'review', 'done'] as const;";
  assert.deepEqual(at(TASKS, second), [`${TASKS}:1`]);
});
