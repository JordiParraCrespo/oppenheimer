import { describe, expect, it } from 'vitest';
import { BotMessageMapper } from '../database/bot-message.mapper';
import { BotMessageOrmEntity } from '../database/bot-message.orm-entity';
import type { BotMessageEntity } from '../domain/messages/bot-message.entity';
import { BotMessageResponseMapper } from '../dtos/bot-message-response.mapper';

/**
 * A message's stored event, whatever its `event` jsonb holds: read into the
 * kind it is with that kind's fields only, answered to the chat and written
 * back the same. What breaks it: a kind added to the wire and not to the
 * reader, a line from before a field was kept failing the whole chat, or a
 * value the mapper never wrote reaching the console. The steps, the images
 * and the media a message carries are `bot-message-step.mapper.spec.ts`'s.
 */

function stored(event: Record<string, unknown> | null, role: string): BotMessageEntity {
  const record = Object.assign(new BotMessageOrmEntity(), {
    id: 'message-1',
    organizationId: 'org-1',
    botId: 'bot-1',
    conversationId: 'bot-1',
    turnId: 'turn-1',
    role,
    content: 'What the bot reads',
    steps: [],
    position: 0,
    attachments: [],
    event,
    pendingMedia: null,
    reaction: null,
    botReaction: null,
    createdAt: new Date('2026-12-01T08:00:00.000Z'),
    updatedAt: new Date('2026-12-01T08:00:00.000Z'),
  });
  return new BotMessageMapper().toDomain(record);
}

const eventOf = (raw: Record<string, unknown>) => stored(raw, 'event').event;

/** Each kind as jsonb hands it back, in an order of its own, and as every reader gets it. */
const KINDS: [kind: string, raw: Record<string, unknown>, json: string][] = [
  [
    'approval',
    {
      stage: 'finished',
      approvalId: 'approval-1',
      sessionId: 'session-1',
      summary: 'Start it',
      tool: 'sessions_start',
      outcome: 'approved',
    },
    '{"kind":"approval","outcome":"approved","tool":"sessions_start","summary":"Start it","sessionId":"session-1","approvalId":"approval-1","stage":"finished"}',
  ],
  // What breaks this: a failure's code lost on the way back, and an English reason in a Spanish chat.
  [
    'approval',
    {
      stage: 'finished',
      cause: { values: { exit: '1' }, code: 'exitCode' },
      reason: 'Exit code 1',
      summary: 'Test it',
      tool: 'run_command',
      outcome: 'failed',
    },
    '{"kind":"approval","outcome":"failed","tool":"run_command","summary":"Test it","sessionId":null,"reason":"Exit code 1","cause":{"code":"exitCode","values":{"exit":"1"}},"stage":"finished"}',
  ],
  [
    'question',
    {
      answers: [{ answer: 'api', question: 'Which package?', pick: 0 }],
      summary: 'Which package?',
      outcome: 'answered',
    },
    '{"kind":"question","outcome":"answered","summary":"Which package?","answers":[{"question":"Which package?","answer":"api"}]}',
  ],
  [
    'form',
    { values: [{ value: 'Madrid', label: 'City', id: 1 }], title: 'Trip', outcome: 'submitted' },
    '{"kind":"form","outcome":"submitted","title":"Trip","values":[{"label":"City","value":"Madrid"}]}',
  ],
  [
    'routine',
    {
      reason: 'access_lost',
      name: 'Deploy watch',
      runId: 'run-1',
      automationId: 'routine-1',
      activity: 'failed',
    },
    '{"kind":"routine","activity":"failed","automationId":"routine-1","runId":"run-1","name":"Deploy watch","reason":"access_lost"}',
  ],
  [
    'bot_message',
    { expectsReply: true, fromBotName: 'Ops', fromBotId: 'bot-2' },
    '{"kind":"bot_message","fromBotId":"bot-2","fromBotName":"Ops","expectsReply":true}',
  ],
  [
    'bot_reply',
    { outcome: 'answered', fromBotName: 'Ops', fromBotId: 'bot-2' },
    '{"kind":"bot_reply","fromBotId":"bot-2","fromBotName":"Ops","outcome":"answered"}',
  ],
  [
    'session',
    {
      match: { count: 2, pattern: 'FAIL', line: 'FAIL src' },
      state: 'matched',
      turn: 3,
      sessionName: 'Fix login',
      sessionId: 'session-1',
      subscriptionId: 'subscription-1',
    },
    '{"kind":"session","subscriptionId":"subscription-1","sessionId":"session-1","sessionName":"Fix login","turn":3,"state":"matched","match":{"pattern":"FAIL","count":2}}',
  ],
  [
    'pull_request',
    {
      event: 'review',
      number: 412,
      repository: 'acme/atlas',
      githubRepoId: '101',
      subscriptionId: 'subscription-1',
    },
    '{"kind":"pull_request","subscriptionId":"subscription-1","githubRepoId":"101","repository":"acme/atlas","number":412,"event":"review"}',
  ],
  [
    'github_ask',
    {
      actorLogin: 'ana',
      url: 'https://github.com/acme/atlas/pull/412',
      isPullRequest: true,
      number: 412,
      repository: 'acme/atlas',
      githubRepoId: '101',
      installationId: 'inst-1',
      via: 'mention',
    },
    '{"kind":"github_ask","via":"mention","installationId":"inst-1","githubRepoId":"101","repository":"acme/atlas","number":412,"isPullRequest":true,"url":"https://github.com/acme/atlas/pull/412","actorLogin":"ana"}',
  ],
  [
    'task',
    {
      to: 'doing',
      from: 'todo',
      event: 'status_changed',
      title: 'Ship it',
      taskId: 'task-1',
      milestoneId: 'milestone-1',
      projectId: 'project-1',
      scope: 'milestone',
      subscriptionId: 'subscription-1',
    },
    '{"kind":"task","subscriptionId":"subscription-1","scope":"milestone","projectId":"project-1","milestoneId":"milestone-1","taskId":"task-1","title":"Ship it","event":"status_changed","from":"todo","to":"doing"}',
  ],
  [
    'goal',
    {
      reason: 'budget',
      limit: 12,
      step: 3,
      objective: 'Tag every invoice',
      goalId: 'goal-1',
      activity: 'paused',
    },
    '{"kind":"goal","activity":"paused","goalId":"goal-1","objective":"Tag every invoice","step":3,"limit":12,"reason":"budget"}',
  ],
  [
    'loop',
    {
      reason: 'failed',
      run: 4,
      intervalMinutes: 30,
      prompt: 'Check the deploy',
      loopId: 'loop-1',
      activity: 'stopped',
    },
    '{"kind":"loop","activity":"stopped","loopId":"loop-1","prompt":"Check the deploy","intervalMinutes":30,"run":4,"reason":"failed"}',
  ],
  [
    'check_back',
    {
      ended: 'expired',
      about: 'The deploy',
      chainStartedAt: '2026-12-01T08:00:00.000Z',
      step: 2,
      chainId: 'chain-1',
    },
    '{"kind":"check_back","chainId":"chain-1","step":2,"chainStartedAt":"2026-12-01T08:00:00.000Z","about":"The deploy","ended":"expired"}',
  ],
  [
    'job',
    {
      published: ['/home/bot/report.pdf', 7],
      durationMs: 1_500,
      exitCode: 0,
      state: 'succeeded',
      command: 'make report',
      name: 'Report',
      jobId: 'j0123456789ab',
    },
    '{"kind":"job","jobId":"j0123456789ab","name":"Report","command":"make report","state":"succeeded","exitCode":0,"durationMs":1500,"published":["/home/bot/report.pdf"]}',
  ],
  [
    'dream',
    { factsAfter: 8, factsBefore: 12, dreamId: 'dream-1', activity: 'dreamed' },
    '{"kind":"dream","activity":"dreamed","dreamId":"dream-1","factsBefore":12,"factsAfter":8}',
  ],
  [
    'compaction',
    { tokensAfter: 21_000, tokensBefore: 92_000 },
    '{"kind":"compaction","tokensBefore":92000,"tokensAfter":21000}',
  ],
];

/** What each kind cannot be read without, and what the rest falls back to. */
const LEAST: [kind: string, raw: Record<string, unknown>, json: string][] = [
  [
    'approval',
    { outcome: 'denied', sessionId: 7, approvalId: 7, stage: 'halfway' },
    '{"kind":"approval","outcome":"denied","tool":"","summary":"","sessionId":null}',
  ],
  [
    'question',
    { outcome: 'dismissed', answers: 'api' },
    '{"kind":"question","outcome":"dismissed","summary":"","answers":[]}',
  ],
  [
    'form',
    { outcome: 'dismissed', values: null },
    '{"kind":"form","outcome":"dismissed","title":"","values":[]}',
  ],
  [
    'routine',
    { activity: 'ran', automationId: 'routine-1', runId: 7, reason: {} },
    '{"kind":"routine","activity":"ran","automationId":"routine-1","runId":null,"name":"","reason":null}',
  ],
  [
    'bot_message',
    { expectsReply: 'yes' },
    '{"kind":"bot_message","fromBotId":null,"fromBotName":"","expectsReply":false}',
  ],
  [
    'bot_reply',
    { outcome: 'failed', fromBotId: 2 },
    '{"kind":"bot_reply","fromBotId":null,"fromBotName":"","outcome":"failed"}',
  ],
  [
    'session',
    { subscriptionId: 's', sessionId: 'x', state: 'completed', turn: '3' },
    '{"kind":"session","subscriptionId":"s","sessionId":"x","sessionName":"","turn":0,"state":"completed"}',
  ],
  [
    'pull_request',
    { subscriptionId: 's', githubRepoId: '101', number: 1, event: 'pr_merged' },
    '{"kind":"pull_request","subscriptionId":"s","githubRepoId":"101","repository":"","number":1,"event":"pr_merged"}',
  ],
  [
    'github_ask',
    {
      via: 'label',
      installationId: 'i',
      githubRepoId: '101',
      number: 1,
      actorLogin: 'ana',
      isPullRequest: 'yes',
      url: 7,
    },
    '{"kind":"github_ask","via":"label","installationId":"i","githubRepoId":"101","repository":"","number":1,"isPullRequest":null,"url":null,"actorLogin":"ana"}',
  ],
  [
    'task',
    {
      subscriptionId: 's',
      scope: 'project',
      projectId: 'p',
      taskId: 't',
      event: 'deleted',
      from: 'limbo',
    },
    '{"kind":"task","subscriptionId":"s","scope":"project","projectId":"p","milestoneId":null,"taskId":"t","title":"","event":"deleted","from":null,"to":null}',
  ],
  [
    'goal',
    { activity: 'met', goalId: 'g', step: '3', limit: '12', reason: 7 },
    '{"kind":"goal","activity":"met","goalId":"g","objective":"","step":0,"limit":null,"reason":null}',
  ],
  [
    'loop',
    { activity: 'ran', loopId: 'l', intervalMinutes: '30', run: null },
    '{"kind":"loop","activity":"ran","loopId":"l","prompt":"","intervalMinutes":null,"run":0,"reason":null}',
  ],
  [
    'check_back',
    { chainId: 'c', chainStartedAt: 'then', ended: true },
    '{"kind":"check_back","chainId":"c","step":0,"chainStartedAt":"then","about":""}',
  ],
  [
    'job',
    { jobId: 'j', state: 'lost', exitCode: '0', published: '/tmp' },
    '{"kind":"job","jobId":"j","name":"","command":"","state":"lost","exitCode":null,"durationMs":0,"published":[]}',
  ],
  [
    'dream',
    { activity: 'undone', dreamId: 'd', factsBefore: '12' },
    '{"kind":"dream","activity":"undone","dreamId":"d","factsBefore":0,"factsAfter":0}',
  ],
  ['compaction', {}, '{"kind":"compaction","tokensBefore":0,"tokensAfter":0}'],
];

describe('a stored event', () => {
  it.each(KINDS)('of kind %s reads, answers and stores as itself', (kind, raw, json) => {
    const message = stored({ unknownField: 1, ...raw, kind }, 'event');
    expect(JSON.stringify(message.event)).toBe(json);
    expect(JSON.stringify(new BotMessageResponseMapper().toResponse(message).event)).toBe(json);
    expect(JSON.stringify(new BotMessageMapper().toPersistence(message).event)).toBe(json);
  });

  it.each(LEAST)('of kind %s falls back on what it cannot read', (kind, raw, json) => {
    const message = stored({ ...raw, kind }, 'event');
    expect(JSON.stringify(message.event)).toBe(json);
    expect(JSON.stringify(new BotMessageResponseMapper().toResponse(message).event)).toBe(json);
  });

  // Every field a kind needs, wrong one at a time: the rest of the row is readable.
  it.each([
    ['approval', 'outcome', 'maybe'],
    ['question', 'outcome', 'maybe'],
    ['form', 'outcome', 'maybe'],
    ['routine', 'activity', 'maybe'],
    ['routine', 'automationId', 7],
    ['bot_reply', 'outcome', 'maybe'],
    ['session', 'state', 'maybe'],
    ['session', 'subscriptionId', 7],
    ['session', 'sessionId', null],
    ['pull_request', 'event', 'maybe'],
    ['pull_request', 'subscriptionId', 7],
    ['pull_request', 'githubRepoId', 101],
    ['pull_request', 'number', '412'],
    ['github_ask', 'via', 'maybe'],
    ['github_ask', 'installationId', 7],
    ['github_ask', 'githubRepoId', 101],
    ['github_ask', 'number', '412'],
    ['github_ask', 'actorLogin', null],
    ['task', 'event', 'maybe'],
    ['task', 'scope', 'maybe'],
    ['task', 'subscriptionId', 7],
    ['task', 'projectId', 7],
    ['task', 'taskId', 7],
    ['goal', 'activity', 'maybe'],
    ['goal', 'goalId', 7],
    ['loop', 'activity', 'maybe'],
    ['loop', 'loopId', 7],
    ['check_back', 'chainId', 7],
    ['check_back', 'chainStartedAt', 7],
    ['job', 'jobId', 7],
    ['job', 'state', 'maybe'],
    ['dream', 'activity', 'maybe'],
    ['dream', 'dreamId', 7],
  ])('of kind %s is none when its %s is %j', (kind, field, value) => {
    const raw = LEAST.find(([known]) => known === kind)?.[1];
    expect(stored({ ...raw, kind, [field]: value }, 'user').event).toBeNull();
  });

  it('is none when there is none, or of a kind this build does not know', () => {
    expect(stored(null, 'user').event).toBeNull();
    expect(stored({}, 'user').event).toBeNull();
    expect(stored({ kind: 'eclipse' }, 'user').event).toBeNull();
    const response = new BotMessageResponseMapper().toResponse(stored(null, 'user'));
    expect(response.event).toBeNull();
  });

  it('drops an answer or a value it cannot read, and keeps the ones it can', () => {
    expect(
      eventOf({
        kind: 'question',
        outcome: 'answered',
        summary: 'Two',
        answers: [
          null,
          'api',
          { question: 'Q' },
          { question: 'Q', answer: 7 },
          { question: 'Q', answer: 'A' },
        ],
      }),
    ).toMatchObject({ answers: [{ question: 'Q', answer: 'A' }] });
    expect(
      eventOf({
        kind: 'form',
        outcome: 'submitted',
        title: 'Trip',
        values: [null, 7, { value: 'V' }, { label: 'L', value: '' }],
      }),
    ).toMatchObject({ values: [{ label: 'L', value: '' }] });
  });

  it.each([
    ['null', null],
    ['a string', 'FAIL'],
    ['no pattern', { count: 2 }],
    ['a count of none', { pattern: 'FAIL', count: 0 }],
    ['a count in words', { pattern: 'FAIL', count: '2' }],
  ])('of a session has no match key at all when it is %s', (_what, match) => {
    const event = eventOf({
      kind: 'session',
      subscriptionId: 's',
      sessionId: 'x',
      state: 'matched',
      match,
    });
    expect(event).not.toHaveProperty('match');
  });
});
