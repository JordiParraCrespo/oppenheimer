import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hitsIn } from './support/harness.mjs';
import practice from './unregistered-class.mjs';

const TASKS = 'apps/api/src/tasks';
const HANDLER = `${TASKS}/commands/pin-task/pin-task.command-handler.ts`;
const IMPORTED =
  "import { PinTaskCommandHandler } from './commands/pin-task/pin-task.command-handler';";

/** The hits in a file whose module says `module`. */
const besideModule = (module, text) =>
  hitsIn(practice, { [`${TASKS}/tasks.module.ts`]: module, [HANDLER]: text });

const handler = '@CommandHandler(PinTaskCommand)\nexport class PinTaskCommandHandler {}';

test('a handler no module names is a hit, and so is one a module only imports', () => {
  assert.deepEqual(besideModule('', handler), [`${HANDLER}:2`]);
  assert.deepEqual(besideModule(IMPORTED, handler), [`${HANDLER}:2`]);
});

test('a class in one of a module’s lists is registered', () => {
  const module = `${IMPORTED}
const commandHandlers = [PinTaskCommandHandler];
@Module({ providers: [...commandHandlers] })
export class TasksModule {}`;
  assert.deepEqual(besideModule(module, handler), []);
});

test('each kind of class that Nest runs is asked for', () => {
  for (const kind of ['QueryHandler', 'Controller', 'Processor']) {
    const text = `@${kind}(X)\nexport class PinTask {}`;
    assert.deepEqual(besideModule('', text), [`${HANDLER}:2`], kind);
  }
});

test('a listener is known by its method, and an injectable nothing calls is not asked for', () => {
  const listener = '@Injectable()\nexport class PinnedListener {\n@OnEvent(X)\nhandle() {}\n}';
  assert.deepEqual(besideModule('', listener), [`${HANDLER}:2`]);
  assert.deepEqual(besideModule('', '@Injectable()\nexport class ParseTaskPipe {}'), []);
});
