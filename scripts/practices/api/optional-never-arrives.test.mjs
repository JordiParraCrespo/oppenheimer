import assert from 'node:assert/strict';
import { test } from 'node:test';
import { linesIn } from '../support/harness.mjs';
import practice from './optional-never-arrives.mjs';

const GATEWAY = 'apps/api/src/voice/infrastructure/groq-speech.gateway.ts';
const at = (text, path = GATEWAY) => linesIn(practice, path, text);

const handed = (parameter, imported) => `${imported}
class A {
  constructor(
    ${parameter},
  ) {}
}`;

test('an optional class that is imported as a type is never handed over', () => {
  const optional = '@Optional() private readonly cache?: CacheService';
  for (const imported of [
    "import type { CacheService } from '@oppenheimer/backend-cache';",
    "import { CACHE, type CacheService } from '@oppenheimer/backend-cache';",
  ]) {
    assert.deepEqual(at(handed(optional, imported)), [4], imported);
  }
  const generic = handed(
    '@Optional() capabilities?: CapabilitiesService<DeploymentCapability>',
    "import type { CapabilitiesService } from '@oppenheimer/backend-core';",
  );
  assert.deepEqual(at(generic), [4]);
  const byDefault = '@Optional() private readonly redis?: Redis';
  assert.deepEqual(at(handed(byDefault, "import type Redis from 'ioredis';")), [4]);
  assert.deepEqual(at(handed(byDefault, "import Redis from 'ioredis';")), []);
});

test('nor is a port with no token, or a class with something beside it', () => {
  const port = "import { HostUsagePort } from '../../hosts/application/host-usage.port';";
  assert.deepEqual(at(handed('@Optional() private readonly usage?: HostUsagePort', port)), [4]);
  const value = "import { CacheService } from '@oppenheimer/backend-cache';";
  for (const parameter of [
    'cache: CacheService | null',
    'cache: CacheService | undefined',
    'cache',
  ]) {
    assert.deepEqual(
      at(handed(`@Optional() private readonly ${parameter}`, value)),
      [4],
      parameter,
    );
  }
});

test('nor is a class that `@Inject()` asks for with no token, or that another name of this file hides', () => {
  const imported = "import type { CacheService } from '@oppenheimer/backend-cache';";
  assert.deepEqual(at(handed('@Optional() @Inject() cache?: CacheService', imported)), [4]);
  assert.deepEqual(
    at(`${imported}\nclass A {\n  @Optional() @Inject() cache?: CacheService;\n}`),
    [3],
  );
  const value = "import { CacheService } from '@oppenheimer/backend-cache';";
  assert.deepEqual(
    at(handed('@Optional() cache?: Cache', `${value} type Cache = CacheService;`)),
    [4],
  );
  assert.deepEqual(
    at(handed('@Optional() cache?: Cache', 'interface Cache { get(): string }')),
    [4],
  );
  const all = "import type * as cache from '@oppenheimer/backend-cache';";
  assert.deepEqual(at(handed('@Optional() cache?: cache.CacheService', all)), [4]);
});

test('a class imported as a value arrives, and so does what has a token', () => {
  const value = "import { CacheService } from '@oppenheimer/backend-cache';";
  assert.deepEqual(at(handed('@Optional() private readonly cache?: CacheService', value)), []);
  const types = "import type { HostUsagePort, Queue } from './types';";
  for (const parameter of [
    '@Optional()\n    @Inject(HOST_USAGE)\n    private readonly usage?: HostUsagePort',
    "@Optional() @InjectQueue('email') private readonly queue: Queue | null",
  ]) {
    assert.deepEqual(at(handed(parameter, types)), [], parameter);
  }
});

test('one that Nest needs stops the API from starting, and a spec hands over its own', () => {
  const imported = "import type { CacheService } from '@oppenheimer/backend-cache';";
  assert.deepEqual(at(handed('private readonly cache: CacheService', imported)), []);
  const optional = handed('@Optional() cache?: CacheService', imported);
  assert.deepEqual(at(optional, 'apps/api/src/voice/__tests__/speech.spec.ts'), []);
  assert.deepEqual(at(optional, 'apps/web/src/lib/speech.ts'), []);
  assert.deepEqual(at(optional, 'packages/backend/core/src/filters/all-exceptions.filter.ts'), [4]);
});
