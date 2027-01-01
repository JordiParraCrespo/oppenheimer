import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hitsIn, saidIn } from '../support/harness.mjs';
import practice from './unparsed-body.mjs';

const SLICE = 'apps/api/src/projects/commands/rename-project';
const REQUEST = `${SLICE}/rename-project.request.dto.ts`;
const IMPORTED = "import { RenameProjectRequest } from './rename-project.request.dto';";

/** What is said where a route takes this parameter, beside the other files of its slice. */
function said(parameter, { imported = IMPORTED, ...files } = {}) {
  const controller = `${imported}
class RenameProjectHttpController {
  rename(@Param('id', ParseUUIDPipe) id: string, ${parameter}) {}
}`;
  return saidIn(practice, { [`${SLICE}/rename-project.http.controller.ts`]: controller, ...files });
}
const taking = (...route) => said(...route).length;

const BODY = '@Body() body: RenameProjectRequest';

test('a class that extends one with a schema is parsed, however far up the schema is', () => {
  const own = 'export class RenameProjectRequest extends createZodDto(renameProjectSchema) {}';
  for (const parameter of [
    BODY,
    BODY.replace('Body', 'Query'),
    BODY.replace('Body', 'Param'),
    '@Query() { name }: RenameProjectRequest',
  ]) {
    assert.equal(taking(parameter, { [REQUEST]: own }), 0, parameter);
  }
  const inherited = `import { NameRequest } from '../../dtos/name.request.dto';
export class RenameProjectRequest extends NameRequest {}`;
  const parent = 'export class NameRequest extends createZodDto(nameSchema) {}';
  const files = { [REQUEST]: inherited, 'apps/api/src/projects/dtos/name.request.dto.ts': parent };
  assert.equal(taking(BODY, files), 0);
});

// Regression: a name of 100,000 characters went through, and the type was called as a request DTO is.
test('a request DTO that is one by its name alone is a hit', () => {
  for (const declared of [
    'export class RenameProjectRequest implements RenameProjectDto { name!: string; }',
    'export class RenameProjectRequest { name!: string; }',
    "export class RenameProjectRequest extends PickType(ProjectResponseDto, ['name']) {}",
    'export interface RenameProjectRequest { name: string }',
    'export type RenameProjectRequest = RenameProjectDto;',
    'class NameRequest extends createZodDto(nameSchema) {}\nexport class RenameProjectRequest implements NameRequest {}',
    '',
  ]) {
    const [what, ...more] = said(BODY, { [REQUEST]: declared });
    assert.match(what ?? '', /`RenameProjectRequest`, which is no class with a schema/, declared);
    assert.deepEqual(more, []);
  }
  assert.equal(taking(BODY), 1, 'the file it is imported from is not there');
});

test('a type that is no class of ours is a hit, for a body, a query and all the parts of the path', () => {
  const imported = "import type { RenameProjectDto } from '@oppenheimer/shared';";
  for (const parameter of [
    '@Body() body: RenameProjectDto',
    '@Query() query: { name: string }',
    '@Param() params: { projectId: string }',
    '@Body() body',
  ]) {
    assert.equal(taking(parameter, { imported }), 1, parameter);
  }
});

// Nest hands the headers on as they came: `isPipeable` of its router leaves them out.
test('all the headers at once are a hit, whatever they are typed with', () => {
  const own = 'export class RenameProjectRequest extends createZodDto(renameProjectSchema) {}';
  const headers = '@Headers() headers: RenameProjectRequest';
  assert.deepEqual(said(headers, { [REQUEST]: own }), [
    'all the headers at once, which no pipe parses',
  ]);
  assert.equal(taking("@Headers('x-signature') signature: string"), 0);
});

test('a class with a schema is a hit where only its type is imported, or a type is made of it', () => {
  const own = 'export class RenameProjectRequest extends createZodDto(renameProjectSchema) {}';
  const typeOnly = [
    IMPORTED.replace('import {', 'import type {'),
    IMPORTED.replace('{ ', '{ type '),
  ];
  for (const imported of typeOnly) {
    assert.match(
      said(BODY, { imported, [REQUEST]: own })[0] ?? '',
      /is imported as a type/,
      imported,
    );
  }
  assert.equal(taking('@Body() body: Partial<RenameProjectRequest>', { [REQUEST]: own }), 1);
});

test('one field, or a pipe of its own, is a question for a reviewer', () => {
  assert.equal(taking("@Query('name') name: string"), 0);
  assert.equal(
    taking('@Body(new ZodValidationPipe(renameProjectSchema)) body: RenameProjectDto'),
    0,
  );
});

test('a spec may hand over what it likes, and another package has no such pipe', () => {
  const takesAnything = 'class A { b(@Body() body: Anything) {} }';
  const paths = [`${SLICE}/__tests__/a.spec.ts`, 'packages/backend/core/src/a.controller.ts'];
  for (const path of paths) assert.deepEqual(hitsIn(practice, { [path]: takesAnything }), [], path);
});
