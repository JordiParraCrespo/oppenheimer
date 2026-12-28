import assert from 'node:assert/strict';
import { test } from 'node:test';
import practice from './hand-built-response.mjs';
import { linesIn } from './support/harness.mjs';

const CONTROLLER = 'apps/api/src/runs/queries/find-runs/find-runs.http.controller.ts';
const IMPORT = `import { RunPageResponseDto, RunResponseDto } from '../../dtos/run.response.dto';\n`;
const PAGE =
  'return { data: runs.map((run) => this.mapper.toResponse(run)), meta: toPageMeta(runs) };';
const at = (text, path = CONTROLLER) => linesIn(practice, path, IMPORT + text);

test('a page put together where it is answered is the mapper’s to build', () => {
  const text = `class C {
  async find(): Promise<RunPageResponseDto> {
    ${PAGE}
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
  const typedCallback =
    'const all = runs.map((run): RunResponseDto => ({ id: run.id, name: run.name }));';
  assert.deepEqual(at(typedCallback), [2]);
  for (const said of ['as RunResponseDto', 'satisfies RunResponseDto']) {
    const typed = `const find = (): RunResponseDto => ({ id: run.id, name: run.name }) ${said};`;
    assert.deepEqual(at(typed), [2], said);
  }
});

test('a route that writes no type down answers what it is described with', () => {
  const route = (decorator, answer = PAGE) =>
    at(`class C {\n  @Get()\n  ${decorator}\n  async find() {\n    ${answer}\n  }\n}`);
  assert.deepEqual(route('@ApiResponse({ status: 200, type: RunPageResponseDto })'), [6]);
  assert.deepEqual(route('@ApiOkResponse({ type: RunPageResponseDto })'), [6]);
  const inCallback = 'return runs.map((run) => ({ id: run.id, name: run.name }));';
  assert.deepEqual(route('@ApiResponse({ status: 200, type: [RunResponseDto] })', inCallback), [6]);
  assert.deepEqual(route('@ApiResponse({ status: 200, description: "The runs" })'), []);
  assert.deepEqual(route('@ApiProblemResponse(404, "RUN_001", { type: RunPageResponseDto })'), []);
  assert.deepEqual(route('@ApiBody({ type: RunPageResponseDto })'), []);
});

test('an answer put together under a name of its own is still written out here', () => {
  const named = (then) => `async function find(): Promise<RunPageResponseDto> {
  const page = { data: runs.map((run) => this.mapper.toResponse(run)), meta: toPageMeta(runs) };
  ${then}
}`;
  assert.deepEqual(at(named('return page;')), [3]);
  assert.deepEqual(at(named('return this.mapper.toPageResponse(page);')), []);
  assert.deepEqual(at('const page = { data: runs, meta: toPageMeta(runs) };'), []);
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
