import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hitsIn } from '../support/harness.mjs';
import practice from './unregistered-class.mjs';

const TASKS = 'apps/api/src/tasks';
const HANDLER = `${TASKS}/commands/pin-task/pin-task.command-handler.ts`;
const IMPORTED =
  "import { PinTaskCommandHandler } from './commands/pin-task/pin-task.command-handler';";

const ROOT = 'apps/api/src/app.module.ts';
const rootOf = (imports) => `@Module({ imports: [${imports}] })\nexport class AppModule {}`;

/** The hits in a file whose module says `module`. */
const besideModule = (module, text) =>
  hitsIn(practice, {
    [ROOT]: rootOf('TasksModule'),
    [`${TASKS}/tasks.module.ts`]: module,
    [HANDLER]: text,
  });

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

// Regression: the classes of a new module were all in its lists, and nothing loaded the module.
test('a module no other one names is a hit, and nobody has to name the root', () => {
  const SHARES = 'apps/api/src/tasks/modules/shares/shares.module.ts';
  const shares = '@Module({ providers: [ShareTask] })\nexport class SharesModule {}';
  const importing = "import { SharesModule } from './tasks/modules/shares/shares.module';";
  const besideRoot = (imports) =>
    hitsIn(practice, { [SHARES]: shares, [ROOT]: `${importing}\n${rootOf(imports)}` });
  assert.deepEqual(besideRoot(''), [`${SHARES}:2`]);
  for (const named of ['SharesModule', 'SharesModule.register()'])
    assert.deepEqual(besideRoot(named), [], named);
});

test('a listener is known by its method, and an injectable nothing calls is not asked for', () => {
  const listener = '@Injectable()\nexport class PinnedListener {\n@OnEvent(X)\nhandle() {}\n}';
  assert.deepEqual(besideModule('', listener), [`${HANDLER}:2`]);
  assert.deepEqual(besideModule('', '@Injectable()\nexport class ParseTaskPipe {}'), []);
});
