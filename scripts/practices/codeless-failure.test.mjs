import assert from 'node:assert/strict';
import { test } from 'node:test';
import practice from './codeless-failure.mjs';
import { linesIn } from './support/harness.mjs';

const at = (text, path = 'apps/api/src/hosts/infrastructure/host.gateway.ts') =>
  linesIn(practice, path, text);
const nest = (names) => `import { ${names} } from '@nestjs/common';`;

test('an exception of Nest’s own is a hit, thrown, handed over, renamed or extended', () => {
  assert.deepEqual(
    at(`${nest('NotFoundException')}\nthrow new NotFoundException('No host');`),
    [2],
  );
  assert.deepEqual(at(`${nest('HttpException')}\nthrow new HttpException({ code }, 409);`), [2]);
  assert.deepEqual(at(`${nest('GoneException as Gone')}\nfind(id, () => new Gone());`), [2]);
  assert.deepEqual(
    at(`${nest('ConflictException')}\nclass HostTaken extends ConflictException {}`),
    [2],
  );
});

test('the domain’s exception of the same name has a code, and testing for Nest’s raises nothing', () => {
  const ours = "import { NotFoundException } from '@oppenheimer/backend-ddd';";
  assert.deepEqual(at(`${ours}\nthrow new NotFoundException();`), []);
  const asked = 'if (error instanceof PayloadTooLargeException) throw new HostFileTooLargeError();';
  assert.deepEqual(at(`${nest('PayloadTooLargeException')}\n${asked}`), []);
});

test('a guard that answers false is a hit, and its helpers may', () => {
  const guard = (method) => `class HostGuard {\n  ${method}(context) {\n    return false;\n  }\n}`;
  assert.deepEqual(at(guard('canActivate'), 'apps/api/src/hosts/guards/host.guard.ts'), [3]);
  assert.deepEqual(at(guard('isExempt'), 'apps/api/src/hosts/guards/host.guard.ts'), []);
});
