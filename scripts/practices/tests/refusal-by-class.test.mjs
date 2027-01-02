import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hitsIn } from '../support/harness.mjs';
import practice from './refusal-by-class.mjs';

const SPEC = 'apps/api/src/projects/__tests__/project.entity.spec.ts';

const PRODUCTION = {
  'packages/backend/ddd/src/exceptions.ts':
    'export class ArgumentInvalidException extends ExceptionBase {}',
  'apps/api/src/projects/application/project-errors.factory.ts':
    'export const ProjectNotFoundError = classes.NOT_FOUND;',
  'apps/api/src/projects/domain/project.entity.ts':
    "throw new ArgumentInvalidException('A slug is lower case');",
  'apps/api/src/projects/application/project.registry.ts':
    "throw new Error('Two projects share a slug');",
  'apps/api/src/projects/domain/project-budget.policy.ts':
    'throw new ArgumentInvalidException(text);\nthrow new RangeError(text);',
  'apps/api/src/projects/domain/project-name.policy.ts': 'export const made = parse;',
};

/** The lines hit in a spec whose one test has these lines, the first of them on line 3. */
const at = (lines, { subject = '../domain/project.entity', path = SPEC } = {}) =>
  hitsIn(practice, {
    ...PRODUCTION,
    [path]: `import { made } from '${subject}';\nit('refuses it', async () => {\n${lines}\n});`,
  }).map((hit) => Number(hit.split(':').at(-1)));

test('a refusal of ours asserted by its class is a hit, awaited or not', () => {
  assert.deepEqual(at('expect(() => made()).toThrow(ArgumentInvalidException);'), [3]);
  assert.deepEqual(at('await expect(made()).rejects.toThrow(ProjectNotFoundError);'), [3]);
  assert.deepEqual(at('await expect(made()).rejects.toBeInstanceOf(AppError);'), [3]);
  assert.deepEqual(at('expect(await made().catch(same)).toBeInstanceOf(AppError);'), [3]);
});

test('so is one asserted by the words its class was given', () => {
  assert.deepEqual(at("expect(() => made()).toThrow('lower case');"), [3]);
  assert.deepEqual(at('expect(() => made()).toThrow(/a slug is/i);'), [3]);
});

test('and one asserted by nothing, where all that the subject throws has a code', () => {
  assert.deepEqual(at('expect(() => made()).toThrow();'), [3]);
});

test('a refusal asserted by its code is none, the class beside it included', () => {
  const byCode = "toThrow(expect.objectContaining({ code: 'GENERIC.ARGUMENT_INVALID' }))";
  assert.deepEqual(at(`expect(() => made()).${byCode};`), []);
  const both = `await expect(made()).rejects.toBeInstanceOf(AppError);
await expect(made()).rejects.toMatchObject({ code: 'PROJECTS_001' });`;
  assert.deepEqual(at(both), []);
});

test('an error with no code of ours keeps its class and its message', () => {
  const registry = { subject: '../application/project.registry' };
  assert.deepEqual(at("expect(() => made()).toThrow('share a slug');", registry), []);
  assert.deepEqual(at('expect(() => made()).toThrow();', registry), []);
  assert.deepEqual(at('expect(() => made()).toThrow(RangeError);'), []);
  assert.deepEqual(at("await expect(made()).rejects.toThrow('connection reset');"), []);
});

test('a bare one is left alone where what is thrown may have no code', () => {
  const bare = 'expect(() => made()).toThrow();';
  assert.deepEqual(at(bare, { subject: '../domain/project-budget.policy' }), []);
  assert.deepEqual(at(bare, { subject: '../domain/project-name.policy' }), []);
});

test('what a schema refuses has none either, nor what the database does in an integration spec', () => {
  assert.deepEqual(at('expect(() => projectSchema.parse({})).toThrow();'), []);
  const path = 'apps/api/src/projects/__tests__/projects.integration.spec.ts';
  assert.deepEqual(at('await expect(made()).rejects.toThrow();', { path }), []);
});

test('that nothing is thrown is no refusal', () => {
  assert.deepEqual(at('expect(() => made()).not.toThrow();'), []);
  assert.deepEqual(at('expect(made()).not.toBeInstanceOf(AppError);'), []);
});
