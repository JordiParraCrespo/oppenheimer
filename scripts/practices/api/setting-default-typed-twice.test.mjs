import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hitsIn } from '../support/harness.mjs';
import practice from './setting-default-typed-twice.mjs';

const RELAY = 'apps/api/src/config/relay.config.ts';
const GATEWAY = 'apps/api/src/relay/infrastructure/preview.gateway.ts';

const CONFIG = `const whole = z.coerce.number().int();
const limit = whole.optional();
const schema = z
  .object({
    previewPort: positiveInt(3011),
    frontendUrl: absoluteUrlSchema.default('http://localhost:3000'),
    secret: z.string().min(8),
    depth: whole,
    proxy: z.object({ hops: z.coerce.number().default(0), key: z.string().optional() }),
    iceServers: z.string().optional(),
    maxPeers: limit,
    publicUrl: absoluteUrlSchema,
    digest: z.string().default('').transform((value) => value || undefined),
    origin: z.url().default('http://localhost'),
  })
  .transform(({ origin, ...rest }) => ({ ...rest, origin: originOf(origin) }));
export const relayConfig = registerAs('relay', () => ({
  ...parseEnv('relay', schema, { previewPort: 'PREVIEW_PORT', secret: 'RELAY_SECRET', channel: 'CHANNEL' }),
  fingerprint: fingerprintOf(process.env.KEY),
  queue: queueFor({ attempts: attemptsOf(process.env.ATTEMPTS) }),
}));`;

const found = (path, read) =>
  hitsIn(practice, { [RELAY]: CONFIG, [path]: `const value = ${read};` });
const isHit = (read) => found(GATEWAY, read).length > 0;

test('a fallback for a setting that its schema gives a value, or stops without, is a hit', () => {
  for (const read of [
    "this.config.get<number>('relay.previewPort') ?? 3011",
    "this.configService.get<string>('relay.frontendUrl') || undefined",
    "configService.get('relay.secret') ?? ''",
    "this.config.get('relay.depth') ?? 1",
    "this.config.get<number>('relay.proxy.hops') ?? 0",
    "this.config.get<number>('relay.previewPort', 3011)",
    "this.config.getOrThrow<number>('relay.previewPort', 3011)",
    "this.config.getOrThrow<number>('relay.previewPort') ?? 3011",
    "Number(this.config.get('relay.previewPort')) || 3011",
    "String(this.config.get('relay.previewPort')) || '3011'",
    "parseInt(this.config.get('relay.previewPort'), 10) || 3011",
    "parseFloat(this.config.get('relay.previewPort')) || 3011",
    "(this.config.get('relay.previewPort') as number) ?? 3011",
    "this.config.get('relay.iceServers') ?? this.config.get('relay.frontendUrl') ?? ''",
  ])
    assert.equal(isHit(read), true, read);
});

test('a setting that may be missing where it is read has its default there', () => {
  for (const key of [
    'iceServers',
    'maxPeers',
    'proxy.key',
    'publicUrl',
    'digest',
    'origin',
    'channel',
    'queue.attempts',
    'fingerprint',
  ])
    assert.equal(isHit(`this.config.get('relay.${key}') ?? ''`), false, key);
});

test('what is no lookup of a named setting with a fallback is left alone', () => {
  for (const read of [
    "this.config.getOrThrow<number>('relay.previewPort')",
    "this.config.get<number>('relay.previewPort')",
    "this.config.get<number>('relay.previewPort') + 1",
    "this.config.get('relay.previewPort', { infer: true })",
    "given ?? this.config.get<number>('relay.previewPort')",
    "Number(this.config.get('relay.previewPort'))",
    "nameOf(this.config.get('relay.previewPort')) ?? 1",
    "this.config.get('relay.iceServers', '')",
    "this.cache.get('relay.previewPort') ?? 1",
    'this.config.get(key) ?? 1',
    `this.config.get(\`relay.\${key}\`) ?? 1`,
    'this.config.get() ?? 1',
    "this.config.get('audio.previewPort') ?? 1",
    "this.config.get('relay.unknown') ?? 1",
    'given ?? 1',
  ])
    assert.equal(isHit(read), false, read);
});

test('every file of the API is read, but for its specs', () => {
  const read = "config.get('relay.previewPort') ?? 1";
  for (const path of ['apps/api/src/main.ts', 'apps/api/src/relay/application/peers.resolver.ts'])
    assert.deepEqual(found(path, read), [`${path}:1`]);
  assert.deepEqual(found('apps/api/src/relay/__tests__/preview.gateway.spec.ts', read), []);
});
