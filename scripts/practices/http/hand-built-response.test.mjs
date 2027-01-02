import assert from 'node:assert/strict';
import { test } from 'node:test';
import { linesIn } from '../support/harness.mjs';
import practice from './hand-built-response.mjs';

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
  assert.deepEqual(route('@ApiResponse({ status: 404, type: RunPageResponseDto })'), []);
  assert.deepEqual(route('@ApiBody({ type: RunPageResponseDto })'), []);
  const [ok, unchanged] = [
    '@ApiResponse({ status: 200, type: RunPageResponseDto })',
    '@ApiResponse({ status: 304 })',
  ];
  assert.deepEqual(route(`${ok} ${unchanged}`), [6]);
  assert.deepEqual(route(`${unchanged} ${ok}`), [6]);
  assert.deepEqual(route(`@ApiNoContentResponse() ${ok}`), [6]);
  assert.deepEqual(route(ok, 'const page = { data: runs, meta }; return page;'), [6]);
});

test('what a route declares goes before what it is described with', () => {
  const text = `class C {
  @ApiResponse({ status: 200, type: RunPageResponseDto })
  async find(): Promise<ListRead<RunPageResponseDto>> {
    return { data, readAt };
  }
}`;
  assert.deepEqual(at(text), []);
});

test('an answer put together under a name of its own is still written out here', () => {
  const named = (then) => `async function find(): Promise<RunPageResponseDto> {
  const page = { data: runs.map((run) => this.mapper.toResponse(run)), meta: toPageMeta(runs) };
  ${then}
}`;
  assert.deepEqual(at(named('return page;')), [3]);
  assert.deepEqual(at(named('return this.mapper.toPageResponse(page);')), []);
  assert.deepEqual(at('const page = { data: runs, meta: toPageMeta(runs) };'), []);
  assert.deepEqual(at(named('if (page.data.length > 0) { return page; }')), [3]);
  const another =
    'const all = pages.map((id) => { const page = this.pages.get(id); return page; });';
  assert.deepEqual(at(named(`${another}\n  return this.mapper.toPageResponse(page, all);`)), []);
});

test('a callback answers for the call it is in, and not for the function around it', () => {
  const lines = 'runs.map((run) => { const line = { id: run.id, name: run.name }; return line; })';
  const answering = (...statements) =>
    at(`function find(): Promise<RunPageResponseDto> {\n${statements.join('\n')}\n}`);
  assert.deepEqual(answering(`return ${lines};`), [3]);
  assert.deepEqual(answering(`const all = ${lines};`, 'return all;'), [3]);
  assert.deepEqual(
    answering(`const all = ${lines};`, 'return this.mapper.toPageResponse(all);'),
    [],
  );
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
  assert.deepEqual(at(text, 'apps/api/src/runs/dtos/run-response.mapper.ts'), []);
  assert.deepEqual(at(text, 'apps/api/src/health/probes/ready.probe.controller.ts'), []);
});
