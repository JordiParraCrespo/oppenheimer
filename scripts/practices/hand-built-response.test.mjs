import assert from 'node:assert/strict';
import { test } from 'node:test';
import practice from './hand-built-response.mjs';
import { linesIn } from './support/harness.mjs';

const CONTROLLER = 'apps/api/src/runs/queries/find-runs/find-runs.http.controller.ts';
const IMPORT = `import { RunPageResponseDto, RunResponseDto } from '../../dtos/run.response.dto';\n`;
const at = (text, path = CONTROLLER) => linesIn(practice, path, IMPORT + text);

test('a page put together where it is answered is the mapper’s to build', () => {
  const text = `class C {
  async find(): Promise<RunPageResponseDto> {
    return { data: runs.map((run) => this.mapper.toResponse(run)), meta: toPageMeta(runs) };
  }
}`;
  assert.deepEqual(at(text), [4]);
});

test('a condition, a callback or a name before it is returned does not hide it', () => {
  const inArm = `function find(): RunResponseDto | null {
  return run ? { id: run.id, name: run.name } : null;
}`;
  assert.deepEqual(at(inArm), [3]);
  const inCallback = `async function find(): Promise<RunResponseDto[]> {
  return runs.map((run) => ({ id: run.id, name: run.name }));
}`;
  assert.deepEqual(at(inCallback), [3]);
  assert.deepEqual(at('const answer: RunResponseDto = { ...run, total: 3 };'), [2]);
});

test('one field wraps an answer and copies nothing', () => {
  const text = 'const find = (): RunPageResponseDto => ({ data: this.mapper.toResponses(runs) });';
  assert.deepEqual(at(text), []);
});

test('an object handed on, or of a type that is no response, is not one', () => {
  const text = `function find(): Promise<RunResponseDto> {
  return this.queries.execute(new FindRunQuery({ id, scope }));
}
const range: DateRange = { from, to };
const read = (): Promise<ListRead<RunResponseDto>> => ({ data, readAt });`;
  assert.deepEqual(at(text), []);
});

test('a mapper builds it, and a probe has no mapper', () => {
  const text = 'const answer = (): RunResponseDto => ({ id: run.id, name: run.name });';
  assert.deepEqual(at(text, 'apps/api/src/runs/run.mapper.ts'), []);
  assert.deepEqual(at(text, 'apps/api/src/health/probes/ready.probe.controller.ts'), []);
});
