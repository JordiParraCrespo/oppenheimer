import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hitsIn } from './support/harness.mjs';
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

test('a key it works out, and the `get` of something else, are left alone', () => {
  const lines = reading(
    `this.configService.get(\`oauth.\${provider}.clientId\`);`,
    "this.cache.get('voice.model');",
    "this.configService.set('voice.model', model);",
    "get('voice.model');",
  );
  assert.deepEqual(lines, []);
});
