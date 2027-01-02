import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hitsIn } from '../support/harness.mjs';
import practice from './faked-by-cast.mjs';

const SPEC = 'apps/api/src/tasks/commands/move-task/__tests__/move-task.command-handler.spec.ts';

/** The module the spec is about, and the typed fakes that exist. */
const MODULE = {
  'apps/api/src/tasks/commands/move-task/move-task.command-handler.ts': `
export class MoveTaskCommandHandler {
  constructor(private readonly tasks: TaskRepositoryPort, private readonly locales: LocaleResolver) {}
}`,
  'apps/api/src/tasks/__tests__/tasks-ports.spec-support.ts': `
export function taskRepositoryFake(answers: Partial<TaskRepositoryPort> = {}) {
  const fake = fakeOf<TaskRepositoryPort>('TaskRepositoryPort');
}
export function commandBusFake() { return fakeOf<CommandBus>('CommandBus'); }`,
};
const IMPORT = "import { MoveTaskCommandHandler } from '../move-task.command-handler';";

/** The lines hit in a spec of that module. */
function at(text) {
  const hits = hitsIn(practice, { ...MODULE, [SPEC]: text });
  return hits.map((hit) => Number(hit.replace(`${SPEC}:`, '')));
}

test('an object cast to a port or to a class it works with is a hit, once', () => {
  assert.deepEqual(at('const tasks = {} as TaskRepositoryPort;'), [1]);
  assert.deepEqual(at('const locales = { resolve } as unknown as LocaleResolver;'), [1]);
  assert.deepEqual(at('const bus = { execute } as Partial<CommandBus> as CommandBus;'), [1]);
  assert.deepEqual(at('const contexts = context as unknown as BotTurnContextResolver;'), [1]);
});

test('a port written out by hand is a hit, however its type is given', () => {
  assert.deepEqual(at('const tasks: TaskRepositoryPort = { move: vi.fn() };'), [1]);
  assert.deepEqual(at('const tasks = { move: vi.fn() } satisfies TaskRepositoryPort;'), [1]);
  assert.deepEqual(at('const tasksOf = (): TaskRepositoryPort => ({ move: vi.fn() });'), [1]);
  assert.deepEqual(at('const bus: CommandBus = { execute: vi.fn() };'), [1]);
});

test('a port declared above and filled later is a hit where it is written out', () => {
  const filled = `let tasks: TaskRepositoryPort;
beforeEach(() => {
  tasks = { move: vi.fn() };
});`;
  assert.deepEqual(at(filled), [3]);
  assert.deepEqual(
    at(filled.replace('{ move', 'taskRepositoryFake({ move').replace('() };', '() });')),
    [],
  );
});

test('one that a test may differ from is a hit, one that adds to a fake is not', () => {
  const made = 'const tasksOf = (given = {}): TaskRepositoryPort => ({ move: vi.fn(), ...given });';
  assert.deepEqual(at(made), [1]);
  assert.deepEqual(at('const tasks: TaskRepositoryPort = { ...taskRepositoryFake(), move };'), []);
});

test('one handed to a constructor is a hit by the type the class takes, `as never` included', () => {
  assert.deepEqual(at(`${IMPORT}\nnew MoveTaskCommandHandler({ move: vi.fn() }, locales);`), [2]);
  assert.deepEqual(at(`${IMPORT}\nnew MoveTaskCommandHandler(tasks, {} as never);`), [2]);
  const declaredAbove = `${IMPORT}
const tasks = { move: vi.fn() };
const handler = new MoveTaskCommandHandler(tasks, locales);
const other = new MoveTaskCommandHandler(tasks, locales);`;
  assert.deepEqual(at(declaredAbove), [2]);
});

test('a part of any type, cast to the whole of it, is a hit in every spec', () => {
  assert.deepEqual(at(`const run = { id: 'run-1' } as Partial<RunEntity> as RunEntity;`), [1]);
  assert.deepEqual(at(`const run = (given as Pick<RunEntity, 'id'>) as RunEntity;`), [1]);
  const spec = 'apps/cli/src/__tests__/launch.spec.ts';
  const client = 'const client = { get } as Partial<ApiClient> as ApiClient;';
  assert.deepEqual(hitsIn(practice, { [spec]: client }), [`${spec}:1`]);
});

test('an object the compiler refused for a type, and that was cast to it all the same, is a hit', () => {
  const spec = 'apps/web/src/tasks/__tests__/link-session-picker.spec.tsx';
  const text = `const app = { container } as unknown as OppenheimerApp;
const given = { id: 'task-1' };
const task = given as unknown as TaskEntity;
const typed = { id: 'task-1' } as TaskEntity;`;
  assert.deepEqual(hitsIn(practice, { [spec]: text }), [`${spec}:1`, `${spec}:3`]);
});

test('a missing value cast to a type that is never missing is a hit in every spec', () => {
  const spec = 'packages/shared/src/__tests__/slug.spec.ts';
  const text = `expect(() => slugOf(null as unknown as string)).toThrow();
const held = { ...session, stoppedAt: (undefined as unknown) as Date };
const state = { detail: null as unknown };
const rows = undefined as Row[] | undefined;
const row = nullableRow as unknown as Row;`;
  assert.deepEqual(hitsIn(practice, { [spec]: text }), [`${spec}:1`, `${spec}:2`]);
});

test('a cast to a part alone, or on to another type, is not, nor a port of another app', () => {
  assert.deepEqual(at(`const change = { id: 'run-1' } as Partial<RunEntity>;`), []);
  assert.deepEqual(at('const row = change as Partial<RunEntity> as Record<string, string>;'), []);
  const spec = 'apps/cli/src/__tests__/launch.spec.ts';
  const text = 'const port: ClockPort = { now: () => at };';
  assert.deepEqual(hitsIn(practice, { [spec]: text }), []);
});

test('the typed fake, the answers it is given and what its support file does are not', () => {
  const text = `${IMPORT}
const answers = { move: vi.fn() } satisfies TaskRepositoryPort;
const tasks = taskRepositoryFake(answers);
const others: TaskRepositoryPort = taskRepositoryFake({ move: vi.fn() });
const failing: TaskRepositoryPort = { ...others, move: vi.fn() };
new MoveTaskCommandHandler(tasks, localeResolverFake());`;
  assert.deepEqual(at(text), []);
});

test('data, an entity and an input that is wrong on purpose are not', () => {
  const text = `const job = { data: { taskId: 'task-1' } } as Job;
const scope = {} as AccessScope;
const repository = { fullName: 'acme/app' } as WorkspaceRepository;
const queue = processor.add.mock.calls[0][0] as Queue;
expect(() => parseStatus('archived' as never)).toThrow();
expect(() => nextRunAt('later' as unknown as Date)).toThrow();`;
  assert.deepEqual(at(text), []);
});

test('a private member, whose type is written in place, is not', () => {
  const text = `const { scripts } = redis as unknown as { scripts: Map<string, string> };
const loose = { id: 7 } as unknown as { id: string };`;
  assert.deepEqual(at(text), []);
});

test('a value of a library that no fake could replace may say so', () => {
  const named = { ...practice, id: 'faked-by-cast' };
  const event = (why) =>
    hitsIn(named, {
      [SPEC]: `// allow(faked-by-cast): ${why}
const event = { type: 'result' } as unknown as SDKMessage;`,
    });
  assert.deepEqual(event("the SDK's event has thirty fields, and the engine reads this one"), []);
  assert.deepEqual(event('needed'), [`${SPEC}:2`]);
});
