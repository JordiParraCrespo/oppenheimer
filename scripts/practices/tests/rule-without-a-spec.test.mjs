import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hitsIn } from '../support/harness.mjs';
import practice from './rule-without-a-spec.mjs';

const RUNS = 'apps/api/src/automations';
const POLICY = `${RUNS}/domain/run-seen.policy.ts`;
const ENTITY = `${RUNS}/domain/automation-run.entity.ts`;
const HANDLER = `${RUNS}/commands/mark-run-seen/mark-run-seen.command-handler.ts`;
const SCHEMA = 'packages/shared/src/schemas/automation.schema.ts';

const seenRefusalOf =
  'export function seenRefusalOf(status: string) {\n  return status === "failed" ? null : status;\n}';

test('a rule no spec reaches is a hit, and one only an integration spec names', () => {
  assert.deepEqual(hitsIn(practice, { [POLICY]: seenRefusalOf }), [`${POLICY}:1`]);
  const inside = 'apps/api/src/automations/modules/runs/domain/run-seen.policy.ts';
  assert.deepEqual(hitsIn(practice, { [inside]: seenRefusalOf }), [`${inside}:1`]);
  const files = {
    [POLICY]: seenRefusalOf,
    [`${RUNS}/__tests__/automations.integration.spec.ts`]: 'expect(seenRefusalOf("queued"))',
    // The console's own function of that name says nothing of this one.
    'apps/web/src/automations/__tests__/run-row.spec.tsx': 'seenRefusalOf(run)',
  };
  assert.deepEqual(hitsIn(practice, files), [`${POLICY}:1`]);
});

test('a new method is a hit in an entity that has a spec', () => {
  const files = {
    [ENTITY]:
      'export class AutomationRunEntity {\n  finish(at: Date) { if (this.endedAt) return; }\n  markSeen(at: Date) { this.props.seenAt ??= at; }\n}',
    [`${RUNS}/__tests__/automation-run.entity.spec.ts`]:
      'AutomationRunEntity.create(run).finish(now);',
  };
  assert.deepEqual(hitsIn(practice, files), [`${ENTITY}:3`]);
});

test('a new entity is a hit, though the specs of others say `rename`, `validate` and even its name', () => {
  const NOTE = 'apps/api/src/projects/domain/project-note.entity.ts';
  const files = {
    [NOTE]: `export class ProjectNoteEntity {
  rename(title: string) { if (title !== this.title) this.title = title; }
  validate() { if (!this.title) throw new TitleMissing(); }
}`,
    [`${RUNS}/__tests__/automation.entity.spec.ts`]:
      'AutomationEntity.create(automation).rename("Nightly");\nexpect(() => automation.validate()).toThrow();',
  };
  assert.deepEqual(hitsIn(practice, files), [`${NOTE}:2`, `${NOTE}:3`]);
  // Making one runs its `validate`, and says nothing of its `rename`.
  files['apps/api/src/projects/__tests__/project-pin.policy.spec.ts'] =
    'isPinned(ProjectNoteEntity.create(note));';
  assert.deepEqual(hitsIn(practice, files), [`${NOTE}:2`]);
});

test('what a class has from the one it extends is reached with it', () => {
  const files = {
    [ENTITY]: `export abstract class ScheduledEntity {
  isDue(now: Date) { return this.nextAt <= now; }
}
export class AutomationRunEntity extends ScheduledEntity {}`,
    [`${RUNS}/__tests__/automation-run.entity.spec.ts`]:
      'expect(AutomationRunEntity.create(run).isDue(now)).toBe(true);',
  };
  assert.deepEqual(hitsIn(practice, files), []);
});

test('what holds nothing yet and what has no name are read past', () => {
  const text = `let cached: Map<string, Run> | undefined;
declare const RELEASE: string;
export default function (run: Run) { return run.endedAt ? 'ended' : 'live'; }
${seenRefusalOf}`;
  assert.deepEqual(hitsIn(practice, { [POLICY]: text }), [`${POLICY}:4`]);
  assert.deepEqual(hitsIn(practice, { [SCHEMA]: text }), []);
});

test('a rule is reached by a spec that names it, or the entity or the handler made of it', () => {
  const inEntity =
    'export class AutomationRunEntity {\n  markSeen() { if (seenRefusalOf(this.status)) throw new RunNotSeen(); }\n}';
  const inHandler =
    'export class MarkRunSeenCommandHandler { execute() { return seenRefusalOf(run.status); } }';
  const reached = (files) => hitsIn(practice, { [POLICY]: seenRefusalOf, ...files });

  const own = { [`${RUNS}/__tests__/run-seen.policy.spec.ts`]: 'seenRefusalOf("failed")' };
  assert.deepEqual(reached(own), []);
  const entitys = {
    [`${RUNS}/__tests__/automation-run.entity.spec.ts`]:
      'AutomationRunEntity.create(run).markSeen()',
  };
  assert.deepEqual(reached({ [ENTITY]: inEntity, ...entitys }), []);
  const handlers = {
    [`${RUNS}/commands/mark-run-seen/__tests__/mark-run-seen.command-handler.spec.ts`]:
      "import { MarkRunSeenCommandHandler } from '../mark-run-seen.command-handler';",
  };
  assert.deepEqual(reached({ [HANDLER]: inHandler, ...handlers }), []);
});

test("a repository's unit spec reaches no rule, since it fakes the database", () => {
  const files = {
    [POLICY]: seenRefusalOf,
    [`${RUNS}/database/automation-run.repository.ts`]: 'seenRefusalOf(row.status);',
    [`${RUNS}/__tests__/automation-run-scope.spec.ts`]:
      "import { AutomationRunRepository } from '../database/automation-run.repository';",
  };
  assert.deepEqual(hitsIn(practice, files), [`${POLICY}:1`]);
});

test('what has no second side is no rule: a constant, a text, a value handed on or filled in', () => {
  const text = `
export const RETRY_AFTER_MS = 5 * 60_000;
export const seenLine = (name: string) => \`\${name} has seen it\`;
export function noteOf(run: Run) { return run.note ?? null; }
export function renamed(run: Run, name: string) { run.name = name; }`;
  assert.deepEqual(hitsIn(practice, { [POLICY]: text }), []);
});

test('a shared schema is a hit for a check written by hand, until a spec parses it', () => {
  const text = `
const noteSchema = z.string().refine((note) => Array.from(note).length <= RUN_SEEN_NOTE_MAX);
export const markRunSeenSchema = z.object({ note: noteSchema.nullable() });
export const runSchema = z.object({ name: z.string().min(1).max(200) });`;
  assert.deepEqual(hitsIn(practice, { [SCHEMA]: text }), [`${SCHEMA}:2`]);
  const parsed = {
    [SCHEMA]: text,
    'packages/shared/src/schemas/__tests__/automation.schema.spec.ts':
      "import { markRunSeenSchema } from '../automation.schema.js';",
  };
  assert.deepEqual(hitsIn(practice, parsed), []);
});
