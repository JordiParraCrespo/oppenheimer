import assert from 'node:assert/strict';
import { test } from 'node:test';
import { linesIn } from '../support/harness.mjs';
import practice from './controller-skips-the-bus.mjs';

const CONTROLLER = 'apps/api/src/projects/queries/find-project/find-project.http.controller.ts';
const at = (text, path = CONTROLLER) => linesIn(practice, path, text);

const handed = (...parameters) => `class A {
  constructor(
    private readonly queryBus: QueryBus,
    ${parameters.join(',\n    ')},
  ) {}
}`;

test('a class of application/, a package’s service, a setting and a port are each a hit', () => {
  for (const parameter of [
    'private readonly access: ProjectAccessPolicy',
    'private readonly cache: CacheService',
    'private readonly storage: StorageService',
    'private readonly config: ConfigService',
    '@Inject(PROJECT_ICONS) private readonly icons: ProjectIconPort',
    "@InjectQueue('email') private readonly queue: Queue<EmailJob>",
    // It hands out all of them.
    'private readonly modules: ModuleRef',
    'private readonly cache',
  ]) {
    assert.deepEqual(at(handed(parameter)), [4], parameter);
  }
});

test('two of them are two, each on its own line', () => {
  const text = handed(
    'private readonly cache: CacheService',
    'private readonly mapper: ProjectMapper',
    '@Inject(PROJECT_ICONS)\n    private readonly icons: ProjectIconPort',
  );
  assert.deepEqual(at(text), [4, 6]);
});

test('one handed to a field is no different', () => {
  const field = (declared) => at(`class A {\n  ${declared}\n}`);
  assert.deepEqual(field('@Inject(CacheService) private readonly cache: CacheService;'), [2]);
  assert.deepEqual(field("@InjectQueue('email') private readonly queue: Queue;"), [2]);
  assert.deepEqual(field('@Inject() private readonly queryBus: QueryBus;'), []);
  assert.deepEqual(field('@ApiProperty() name: string;'), []);
  assert.deepEqual(
    field('private readonly logger = new Logger(FindProjectHttpController.name);'),
    [],
  );
});

test('the buses and what builds the answer are what a controller is handed', () => {
  const text = handed(
    'private readonly commandBus: CommandBus',
    'private readonly mapper: ProjectMapper',
    'private readonly responses: SessionResponseFactory',
  );
  assert.deepEqual(at(text), []);
});

test('a handler is handed the cache, and a probe has no handler to ask', () => {
  const text = handed('private readonly cache: CacheService');
  for (const path of [
    'apps/api/src/projects/queries/find-project/find-project.query-handler.ts',
    'apps/api/src/health/probes/health.probe.controller.ts',
    'apps/api/src/auth/__tests__/guarded.http.controller.ts',
    'apps/docs/src/shown/find-project.http.controller.ts',
  ]) {
    assert.deepEqual(at(text, path), [], path);
  }
});
