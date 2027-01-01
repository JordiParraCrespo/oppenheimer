import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hitsIn } from '../support/harness.mjs';
import practice from './unknown-setting.mjs';

const VOICE = 'apps/api/src/config/voice.config.ts';
const HANDLER = 'apps/api/src/voice/commands/transcribe/transcribe.command-handler.ts';

const SETTINGS = {
  'apps/api/src/app.module.ts': `
@Module({ imports: [ConfigModule.forRoot({ load: [voiceConfig, oauthConfig] }), VoiceModule] })
export class AppModule {}`,
  [VOICE]: `const env = z.object({ sttModel: z.string().optional() });
export const voiceConfig = registerAs('voice', () => {
  const maxSeconds = 60;
  return { ...env.parse(process.env), maxSeconds };
});`,
  'apps/api/src/config/oauth.config.ts': `
export const oauthConfig = registerAs('oauth', () => ({ google: { clientId: read('ID') } }));`,
};

const found = (files) => hitsIn(practice, { ...SETTINGS, ...files });

/** The lines hit in a handler that reads these, one on a line. */
const reading = (...reads) =>
  found({ [HANDLER]: reads.join('\n') }).map((hit) => Number(hit.split(':')[1]));

const PUSH = 'apps/api/src/config/push.config.ts';

/** The hits when a new namespace is declared beside a module that says this. */
const declaring = (module) =>
  found({
    [PUSH]: "export const pushConfig = registerAs('push', () => ({ topic: read('TOPIC') }));",
    'apps/api/src/push/push.module.ts': `@Module({ ${module} }) class PushModule {}`,
  });

test('a namespace that no `ConfigModule` is given is a hit where it is declared', () => {
  const modules = [
    '',
    'providers: [pushConfig]',
    'imports: [ConfigModule.forRoot({ load: [] })], providers: [{ inject: [pushConfig.KEY] }]',
  ];
  for (const module of modules) assert.deepEqual(declaring(module), [`${PUSH}:1`], module);
  assert.deepEqual(declaring('imports: [ConfigModule.forFeature([pushConfig])]'), []);
});

test('a key its namespace does not have is a hit, and so is a namespace there is not', () => {
  const lines = reading(
    "this.configService.get<string>('voice.model');",
    "this.config.getOrThrow('oauth.google.clientSecret');",
    "configService.get('audio.sttModel');",
  );
  assert.deepEqual(lines, [1, 2, 3]);
});

test('a key it has is not, however the namespace says it', () => {
  const lines = reading(
    "this.configService.get<string>('voice.sttModel');",
    "config.get('voice.maxSeconds');",
    "configService.getOrThrow('oauth.google.clientId');",
    "configService.get('voice');",
  );
  assert.deepEqual(lines, []);
});

test('a key that a deployment may leave out is not read as if it were there', () => {
  const GITHUB = 'apps/api/src/config/github.config.ts';
  const config = `const perHour = z.coerce.number().optional();
const schema = z
  .object({
    slug: z.string().min(1).optional(),
    maxCalls: perHour,
    app: z.object({ id: z.string().optional().transform(Number) }),
    url: z.url().optional(),
    origin: z.url().optional(),
    apiUrl: z.url().default('https://api.github.com'),
  })
  .transform(({ url, origin = url, ...rest }) => ({ ...rest, url: url ?? API, origin }));
export const githubConfig = registerAs('github', () =>
  parseEnv('github', schema, { slug: 'GITHUB_SLUG', 'app.id': 'GITHUB_APP_ID', channel: 'CHANNEL' }),
);`;
  const read = (reader, key) =>
    found({
      [GITHUB]: config,
      'apps/api/src/github/github.module.ts':
        'const module = ConfigModule.forRoot({ load: [githubConfig] });',
      [HANDLER]: `const value = this.configService.${reader}('github.${key}');`,
    });
  assert.deepEqual(read('getOrThrow<string>', 'slug'), [`${HANDLER}:1`]);
  assert.deepEqual(read('getOrThrow', 'app.id'), [`${HANDLER}:1`]);
  assert.deepEqual(read('getOrThrow', 'maxCalls'), [`${HANDLER}:1`]);
  assert.deepEqual(read('get<string>', 'slug'), []);
  for (const key of ['app', 'url', 'origin', 'apiUrl', 'channel']) {
    assert.deepEqual(read('getOrThrow', key), [], key);
  }
});

test('a key it works out, and the `get` of something else, are left alone', () => {
  const lines = reading(
    `this.configService.get(\`oauth.\${provider}.clientId\`);`,
    "this.cache.get('voice.model');",
    "this.configService.set('voice.model', model);",
    "get('voice.model');",
    'this.configService.get();',
  );
  assert.deepEqual(lines, []);
});

test('a setting looked up in a method of a handler is a hit, and one behind a getter is not', () => {
  const QUERY = 'apps/api/src/voice/queries/find-voice/find-voice.query-handler.ts';
  const lookup = "this.configService.get<string>('voice.sttModel')";
  const hits = (path, line, method = 'async execute({ clips })') =>
    found({
      [path]: `class Handler {
  ${method} {
    ${line}
  }
  private get model() {
    return ${lookup};
  }
}`,
    });
  for (const path of [HANDLER, QUERY]) {
    assert.deepEqual(hits(path, `return this.speech.read(${lookup} ?? 'whisper');`), [`${path}:3`]);
    assert.deepEqual(hits(path, `return clips.map(() => ${lookup});`), [`${path}:3`]);
    assert.deepEqual(hits(path, `return ${lookup};`, 'private modelFor()'), [`${path}:3`]);
    assert.deepEqual(hits(path, 'return this.speech.read(this.model);'), []);
  }
  assert.deepEqual(hits('apps/api/src/voice/application/voice.tool.ts', `return ${lookup};`), []);
});

test('a module that reads the environment itself is a hit, whichever of its folders does', () => {
  const read = (path) => found({ [path]: 'const url = process.env.VOICE_URL;' });
  const policy = 'apps/api/src/voice/domain/voice.policy.ts';
  assert.deepEqual(read(HANDLER), [`${HANDLER}:1`]);
  assert.deepEqual(read(policy), [`${policy}:1`]);
  assert.deepEqual(read('apps/api/src/voice/voice.module.ts'), [
    'apps/api/src/voice/voice.module.ts:1',
  ]);
});

test('what runs before Nest has nothing else to read', () => {
  const first = [
    'apps/api/src/config/env.ts',
    'apps/api/src/main.ts',
    'apps/api/src/database/seed.ts',
    'apps/api/src/auth/infrastructure/better-auth.config.ts',
  ];
  for (const path of first) assert.deepEqual(found({ [path]: 'run(process.env.PORT);' }), [], path);
});
