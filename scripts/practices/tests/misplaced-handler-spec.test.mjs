import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hitsIn, saidIn } from '../support/harness.mjs';
import practice from './misplaced-handler-spec.mjs';

const OWN = 'apps/api/src/bots/__tests__';

const TAKES_ONE = `import { ArchiveBotCommand } from '../commands/archive-bot/archive-bot.command';
import { ARCHIVE_BATCH, ArchiveBotCommandHandler } from '../commands/archive-bot/archive-bot.command-handler';
import { BotLoaderResolver } from '../application/bot-loader.resolver';
import { BotRunsResolver } from '../application/bot-runs.resolver';
import { BotStoppedDomainEventHandler } from '../application/event-handlers/bot-stopped.domain-event-handler';
import { BotArchivedDomainEvent } from '../domain/events/bot-archived.domain-event';
import { FakeClock } from './clock.spec-support';`;
const TAKES_ANOTHER =
  "import { FindBotQueryHandler } from '../queries/find-bot/find-bot.query-handler';";

/** Whether a spec of the module's own folder that says this is a hit. */
const isHit = (text, name = 'bot-archive.spec.ts') =>
  hitsIn(practice, { [`${OWN}/${name}`]: text }).length > 0;

test('a spec that is named after a handler sits in its slice', () => {
  const named = [
    'archive-bot.command-handler.spec.ts',
    'find-bot.query-handler.spec.ts',
    'bot-archives.command-handlers.spec.ts',
  ];
  for (const name of named) assert.ok(isHit('', name), name);
  const inTheSlice =
    'apps/api/src/bots/commands/archive-bot/__tests__/archive-bot.command-handler.spec.ts';
  assert.deepEqual(hitsIn(practice, { [inTheSlice]: TAKES_ONE }), []);
});

test('a module inside another has its slices too', () => {
  const path = 'apps/api/src/chat/modules/bots/__tests__/archive-bot.command-handler.spec.ts';
  assert.deepEqual(hitsIn(practice, { [path]: '' }), [`${path}:1`]);
});

test('so does one that builds a handler and what the handler is given, whatever its name', () => {
  const builds = [
    'new ArchiveBotCommandHandler(botRepositoryFake()).execute(new ArchiveBotCommand(id));',
    'new ArchiveBotCommandHandler(new BotLoaderResolver(bots));',
    'const loader = new BotLoaderResolver(bots);\nnew ArchiveBotCommandHandler(bots, loader);',
    'let loader;\nbeforeEach(() => { loader = new BotLoaderResolver(bots); });\nconst build = () => new ArchiveBotCommandHandler(loader);',
    'const runs = new BotRunsResolver();\nconst loader = new BotLoaderResolver(runs);\nnew ArchiveBotCommandHandler(loader);',
    'new ArchiveBotCommandHandler(bots);\nexpect(sent).toEqual(new BotArchivedDomainEvent(id));',
    'new FakeClock().start();\nnew ArchiveBotCommandHandler(bots);',
  ];
  for (const text of builds) assert.ok(isHit(`${TAKES_ONE}\n${text}`), text);
});

test('a theme that runs through several pieces is the module’s', () => {
  const handler = 'const handler = new ArchiveBotCommandHandler(bots);';
  assert.ok(!isHit(`${TAKES_ONE}\n${TAKES_ANOTHER}\n${handler}\nnew FindBotQueryHandler(bots);`));
  assert.ok(
    !isHit(`${TAKES_ONE}\n${handler}\nnew BotStoppedDomainEventHandler(bots).handle(event);`),
  );
  assert.ok(!isHit(`${TAKES_ONE}\n${handler}\nconst loader = new BotLoaderResolver(bots);`));
});

// Regression: the spec of a policy with one case of the command that asks it was told to move into the slice.
test('so is one that tries a function of the module beside the handler', () => {
  const calls = `import { isArchived } from '../domain/bot-archive.policy';
import { archivedAtOf } from '../infrastructure/bot-archive.util';
import { sentIn } from './outbox.spec-support';
import { batchOf } from '../commands/archive-bot/archive-bot.util';
import { isStarred } from '../../stars/domain/star.policy';
new ArchiveBotCommandHandler(bots);`;
  const expects = (text) => isHit(`${TAKES_ONE}\n${calls}\n${text}`);
  assert.ok(!expects('expect(isArchived(bot)).toBe(true);'));
  assert.ok(!expects('expect(() => archivedAtOf(null)).toThrow();'));
  for (const about of [
    'const bot = isArchived(row);\nexpect(bot).toBe(true);',
    'expect(answer).toBe(archivedAtOf(row));',
    'expect(sentIn(outbox)).toEqual([]);',
    'expect(batchOf(bots)).toHaveLength(2);',
    'expect(isStarred(bot)).toBe(true);',
  ])
    assert.ok(expects(about), about);
});

test('a handler that a spec only names is not what it tries', () => {
  assert.ok(!isHit(`${TAKES_ONE}\nexpect(providers).toContain(ArchiveBotCommandHandler);`));
  assert.ok(!isHit("import { isArchived } from '../domain/bot-archive.policy';"));
});

test('only the unit specs of a module are asked', () => {
  const builds = `${TAKES_ONE}\nnew ArchiveBotCommandHandler(bots);`;
  const others = [
    `${OWN}/bot-archive.integration.spec.ts`,
    `${OWN}/archive-bot.command-handler.e2e.spec.ts`,
    'apps/api/src/__tests__/bot-archive.spec.ts',
    'packages/shared/src/bots/__tests__/bot-archive.spec.ts',
  ];
  for (const path of others) assert.deepEqual(hitsIn(practice, { [path]: builds }), [], path);
});

test('it says which slice, or both', () => {
  const saysOf = (text) => saidIn(practice, { [`${OWN}/bot.command-handlers.spec.ts`]: text });
  assert.deepEqual(saysOf(`${TAKES_ONE}\n${TAKES_ANOTHER}`), [
    "a handler's spec, outside `commands/archive-bot` and `queries/find-bot`",
  ]);
  assert.deepEqual(saysOf(''), ["a handler's spec, outside its slice"]);
});
