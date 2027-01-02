import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hitsIn } from '../support/harness.mjs';
import practice from './undocumented-failure.mjs';

const TASKS = 'apps/api/src/tasks';
const NOT_FOUND = 'throw new TaskNotFoundError();';

const MODULE = {
  [`${TASKS}/domain/tasks.errors.ts`]: `export const TaskErrors = {
  NOT_FOUND: { code: 'TASKS_001', message: 'Task not found', httpStatus: 404 },
  /** Nothing is pinned once it is closed. */
  CLOSED: {
    code: 'TASKS_002',
    message: 'That task is closed',
    httpStatus: 409,
  },
  TOO_MANY: { httpStatus: 409, code: 'TASKS_003', message: \`At most \${TASKS_MAX}\` } as const,
  WRONG_HOST: { code: HOST_CODES.WRONG, message: 'Not there', httpStatus: 409 },
} satisfies Record<string, ErrorDefinition>;`,
  [`${TASKS}/application/task-errors.factory.ts`]: `const { classes } = namedCatalogErrors('Task', TaskErrors);
export const TaskNotFoundError = classes.NOT_FOUND;
export const TooManyTasksError = classes.TOO_MANY;
export const WrongHostError = classes.WRONG_HOST;
export const TaskMovedError = classes.MOVED;`,
  [`${TASKS}/decorators/task-problem-responses.decorator.ts`]: `export const TaskProblemResponses = () =>
  applyDecorators(ApiProblemResponse({ status: 404, code: 'TASKS_001' }));`,
  [`${TASKS}/domain/task-cursor.policy.ts`]: `export const taskCursor = listCursorOf('tasks');
export const decodeTaskCursor = taskCursor.decode;`,
  [`${TASKS}/domain/timeline-cursor.policy.ts`]:
    'export function decodeTimelineCursor(raw) { return parsed(raw) ?? null; }',
  [`${TASKS}/domain/pinnable.policy.ts`]: `export async function requirePinnable(tasks, id) {
  const found = await tasks.findOneById(id);
  if (found.isNone()) throw new TaskNotFoundError();
}
export function throwIfRefused(refusal) {
  if (refusal === 'closed') throw new AppError(TaskErrors.CLOSED);
}`,
};

/** The lines hit in a route whose handler runs `body`: its decorator is on line 4, its send on 7. */
function undocumented(body, { decorator = '', imported = '', comment = '', parameter = '' } = {}) {
  const files = {
    ...MODULE,
    [`${TASKS}/commands/pin-task/pin-task.http.controller.ts`]: `import { PinTaskCommand } from './pin-task.command';
${imported}
export class PinTaskHttpController {
  ${decorator}
  pin(${parameter}) {
    ${comment}
    return this.commandBus.execute(new PinTaskCommand());
  }
}`,
    [`${TASKS}/commands/pin-task/pin-task.command-handler.ts`]: `import { TaskNotFoundError } from '../../application/task-errors.factory';
import { requirePinnable, throwIfRefused } from '../../domain/pinnable.policy';
export class PinTaskCommandHandler {
  execute() { ${body} }
}`,
  };
  const hits = hitsIn({ ...practice, id: 'undocumented-failure' }, files);
  return hits.map((hit) => Number(hit.split(':').at(-1)));
}

test('a failure the handler raises by name is a hit where the route sends its command', () => {
  assert.deepEqual(undocumented(NOT_FOUND), [7]);
  assert.deepEqual(undocumented('return requireFound(found, TaskNotFoundError);'), [7]);
  assert.deepEqual(undocumented('throw new AppError(TaskErrors.CLOSED);'), [7]);
  assert.deepEqual(undocumented('requireTenant(scope);'), [7]);
});

test('an entry is read however it is written, and one that is not found is a hit, not a crash', () => {
  // `limit-in-text` asks for a template, with the constant in it.
  assert.deepEqual(undocumented('throw new TooManyTasksError();'), [7]);
  assert.deepEqual(undocumented('throw new AppError(TaskErrors.TOO_MANY);'), [7]);
  const decorator = `@ApiProblemResponse({ status: 409, code: 'TASKS_003' })`;
  assert.deepEqual(undocumented('throw new TooManyTasksError();', { decorator }), []);
  assert.deepEqual(undocumented('throw new TaskMovedError();'), [7]);
});

test('a code kept in a constant is documented by that constant, and by no other', () => {
  const coded = (code) => `@ApiProblemResponse({ status: HttpStatus.CONFLICT, code: ${code} })`;
  const wrongHost = 'throw new WrongHostError();';
  assert.deepEqual(undocumented(wrongHost), [7]);
  assert.deepEqual(undocumented(wrongHost, { decorator: coded("'TASKS_001'") }), [7]);
  assert.deepEqual(undocumented(wrongHost, { decorator: coded('HOST_CODES.WRONG') }), []);
});

test('it is documented by its code, wherever a decorator of the route says it', () => {
  const coded = (code) => `@ApiProblemResponse({ status: 404, code: ${code} })`;
  const listed = coded(`['TASKS_001', 'TASKS_009']`);
  assert.deepEqual(undocumented(NOT_FOUND, { decorator: listed }), []);
  const fromCatalog = coded('TaskErrors.NOT_FOUND.code');
  assert.deepEqual(undocumented(NOT_FOUND, { decorator: fromCatalog }), []);
  const imported = `import { TaskProblemResponses } from '../../decorators/task-problem-responses.decorator';`;
  assert.deepEqual(undocumented(NOT_FOUND, { decorator: '@TaskProblemResponses()', imported }), []);
  assert.deepEqual(undocumented(NOT_FOUND, { decorator: coded(`'TASKS_009'`) }), [7]);
});

test('a route left out of the reference has nowhere to document it', () => {
  assert.deepEqual(undocumented(NOT_FOUND, { decorator: '@ApiExcludeEndpoint()' }), []);
});

test('a cursor that can be refused and a throttle are failures of the route', () => {
  assert.deepEqual(undocumented('listPageRequestOf(page, taskCursor);'), [7]);
  assert.deepEqual(undocumented('decodeTaskCursor(cursor);'), [7]);
  assert.deepEqual(undocumented('decodeTimelineCursor(cursor);'), []);
  assert.deepEqual(undocumented('', { decorator: '@Throttle({ default: { limit: 5 } })' }), [4]);
});

test('a schema refuses for the route that takes a body or a query', () => {
  const taking = (parameter, decorator) => undocumented('', { parameter, decorator });
  assert.deepEqual(taking('@Body() body: PinTaskRequest'), [5]);
  assert.deepEqual(taking('@Query() { page }: FindTasksRequest'), [5]);
  assert.deepEqual(taking('@Body(new ZodValidationPipe(pinSchema)) body: PinBody'), [5]);
  const coded = (code) => `@ApiProblemResponse({ status: 400, code: ${code} })`;
  assert.deepEqual(taking('@Body() body: PinTaskRequest', coded(`'TENANT_001'`)), [5]);
  const both = coded(`['TENANT_001', 'VALIDATION_FAILED']`);
  assert.deepEqual(taking('@Body() body: PinTaskRequest', both), []);
});

test('a parameter that no schema reads refuses nothing of that kind', () => {
  const taking = (parameter) => undocumented('', { parameter });
  assert.deepEqual(taking(`@Query('limit') limit?: string`), []);
  assert.deepEqual(taking(`@Param('id', ParseUUIDPipe) id: string`), []);
  assert.deepEqual(taking('@CurrentUser() user: { id: string }'), []);
});

test('a guard refuses for the route, and one decorator of the class says so', () => {
  assert.deepEqual(undocumented('', { decorator: '@UseGuards(ApiAuthGuard, ScopesGuard)' }), [4]);
  const documented = '@ApiAuthProblemResponses() @UseGuards(ApiAuthGuard, ScopesGuard)';
  assert.deepEqual(undocumented('', { decorator: documented }), []);
  assert.deepEqual(undocumented('', { decorator: '@UseGuards(OptionalApiAuthGuard)' }), []);
});

test('a function the handler calls counts for what it raises whatever it is given', () => {
  assert.deepEqual(undocumented('return requirePinnable(this.tasks, id);'), [7]);
  assert.deepEqual(undocumented('return throwIfRefused(refusal);'), []);
});

test('an error that is only compared with is not raised', () => {
  assert.deepEqual(undocumented('return error.code === TaskErrors.CLOSED.code;'), []);
  assert.deepEqual(undocumented('return error instanceof TaskNotFoundError;'), []);
});

test('a route that never asks for what fails says so', () => {
  const comment = '// allow(undocumented-failure): only the bot sends the title that is refused.';
  assert.deepEqual(undocumented(NOT_FOUND, { comment }), []);
});
