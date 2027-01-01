import assert from 'node:assert/strict';
import { test } from 'node:test';
import { linesIn } from '../support/harness.mjs';
import practice from './codeless-failure.mjs';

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

test('an exception of another package of Nest’s has no code either', () => {
  const throttled = "import { ThrottlerException } from '@nestjs/throttler';";
  assert.deepEqual(at(`${throttled}\nthrow new ThrottlerException();`), [2]);
  const socket = "import { WsException } from '@nestjs/websockets';";
  assert.deepEqual(at(`${socket}\nthrow new WsException('No session');`), [2]);
});

test('the domain’s exception of the same name has a code, and testing for Nest’s raises nothing', () => {
  const ours = "import { NotFoundException } from '@oppenheimer/backend-ddd';";
  assert.deepEqual(at(`${ours}\nthrow new NotFoundException();`), []);
  const asked = 'if (error instanceof PayloadTooLargeException) throw new HostFileTooLargeError();';
  assert.deepEqual(at(`${nest('PayloadTooLargeException')}\n${asked}`), []);
});

const GUARD = 'apps/api/src/hosts/guards/host.guard.ts';
const guard = (answer, method = 'canActivate') =>
  at(`class HostGuard {\n  async ${method}(context) {\n    return ${answer};\n  }\n}`, GUARD);

test('a guard that answers false, or what may be false, is a hit, and its helpers may', () => {
  for (const answer of ['false', 'user.isAdmin', 'Boolean(host)', 'this.isPaired(host)']) {
    assert.deepEqual(guard(answer), [3], answer);
    assert.deepEqual(guard(answer, 'isExempt'), [], answer);
  }
  assert.deepEqual(guard('hosts.some((host) => { return host.isPaired; }) || refuse()'), [3]);
});

test('a guard that lets the request in, or passes on what the one it extends said, is not', () => {
  assert.deepEqual(guard('true'), []);
  assert.deepEqual(guard('await super.canActivate(context)'), []);
  assert.deepEqual(guard('(await super.canActivate(context)) as boolean'), []);
  const within = (body) => at(`class HostGuard { canActivate(context) { ${body} } }`, GUARD);
  assert.deepEqual(within('names.some((name) => { return name === x; }); return true;'), []);
  assert.deepEqual(within('if (isPaired) return;'), []);
});

test('a failure written on the response by hand is a hit, and a success or a probe’s is not', () => {
  const controller = 'apps/api/src/hosts/queries/find-host/find-host.http.controller.ts';
  assert.deepEqual(at("response.status(404).json({ message: 'No host' });", controller), [1]);
  assert.deepEqual(at('response.sendStatus(HttpStatus.FORBIDDEN);', GUARD), [1]);
  const interceptor = 'apps/api/src/hosts/interceptors/host.interceptor.ts';
  assert.deepEqual(at('response.status(503);', interceptor), [1]);
  assert.deepEqual(at('response.status(HttpStatus.NOT_FOUND).end();', controller), [1]);
  assert.deepEqual(at('response.status(204);\nresponse.status(HttpStatus.OK);', controller), []);
  assert.deepEqual(at('@ApiProblemResponse({ status: 404 })\nclass A {}', controller), []);
  assert.deepEqual(at('if (refusedWith(404)) return null;', controller), []);
  const probe = 'apps/api/src/health/probes/health.probe.controller.ts';
  assert.deepEqual(at('response.status(HttpStatus.SERVICE_UNAVAILABLE);', probe), []);
});
