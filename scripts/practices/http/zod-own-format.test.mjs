import assert from 'node:assert/strict';
import { test } from 'node:test';
import { linesIn } from '../support/harness.mjs';
import practice from './zod-own-format.mjs';

const DTO = 'packages/shared/src/schemas/host.schema.ts';
const MESSAGE = 'packages/shared/src/protocol/host-exec.ts';

/** The lines hit in a schema with these fields, one on a line. */
const fieldsIn = (path, ...fields) =>
  linesIn(practice, path, fields.map((f) => `${f};`).join('\n'));

test('a format of Zod’s own in a contract is a hit, on a string or by itself', () => {
  const hits = fieldsIn(
    DTO,
    'const id = z.string().uuid()',
    'const ids = z.array(z.uuid()).min(1)',
    'const at = z.string().datetime({ offset: true })',
    'const until = z.iso.datetime().optional()',
    'const link = z.string().trim().max(2_000).url()',
    'const logo = z.url().nullable()',
  );
  assert.deepEqual(hits, [1, 2, 3, 4, 5, 6]);
});

test('so is one in a request whose schema only the API has', () => {
  const REQUEST = 'apps/api/src/users/queries/find-users/find-users.request.dto.ts';
  assert.deepEqual(fieldsIn(REQUEST, 'const teamId = z.string().uuid().optional()'), [1]);
});

test('ours are not, nor is a format that has none of ours', () => {
  const hits = fieldsIn(
    DTO,
    'const id = uuidSchema.optional()',
    'const at = instantSchema',
    'const link = z.string().trim().pipe(absoluteUrlSchema)',
    'const legacyId = z.string().trim().guid()',
    'const email = z.string().email()',
    'const key = uuid()',
  );
  assert.deepEqual(hits, []);
});

test('a message of the link takes an email of ours too', () => {
  const hits = fieldsIn(
    MESSAGE,
    'const commandId = z.uuid()',
    'const email = z.string().email()',
    'const baseUrl = z.url().max(512)',
    'const at = wireInstant()',
    'const account = wireEmail()',
  );
  assert.deepEqual(hits, [1, 2, 3]);
});

test('the file that pins them on the link, a spec and what a bot is asked are not read', () => {
  const own = 'z.email({ pattern: EMAIL_PATTERN })';
  const elsewhere = [
    'packages/shared/src/protocol/formats.ts',
    'packages/shared/src/protocol/__tests__/formats.spec.ts',
    'apps/api/src/bots-chat/application/messages/bot-image-tools.factory.ts',
  ];
  for (const path of elsewhere) assert.deepEqual(fieldsIn(path, own, 'z.uuid()'), [], path);
});
