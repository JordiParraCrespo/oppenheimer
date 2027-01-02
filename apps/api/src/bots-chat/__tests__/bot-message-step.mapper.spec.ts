import type { Visual } from '@oppenheimer/shared';
import { describe, expect, it } from 'vitest';
import { BotMessageMapper } from '../database/bot-message.mapper';
import { BotMessageOrmEntity } from '../database/bot-message.orm-entity';
import { toMailDraft } from '../domain/messages/bot-mail-draft.policy';
import { toShownImages } from '../domain/messages/bot-shown-image.policy';
import { toVisual } from '../domain/messages/bot-visual.policy';
import { toSubagentRuns } from '../domain/turns/bot-subagent.policy';
import { BotMessageResponseMapper } from '../dtos/bot-message-response.mapper';

/**
 * What a message holds besides its words, read from jsonb whatever a row
 * has: the calls of an activity line with the drafts, visuals and runs they
 * kept, the images, the media still to read. What breaks it: a step written
 * before a field existed failing the chat, a malformed draft or visual drawn
 * on a card, or a field lost or reordered on the way back. The events are
 * `bot-message-event.mapper.spec.ts`'s.
 */

const mapper = () => new BotMessageMapper();

function record(overrides: Partial<BotMessageOrmEntity> = {}): BotMessageOrmEntity {
  return Object.assign(new BotMessageOrmEntity(), {
    id: 'message-1',
    organizationId: 'org-1',
    botId: 'bot-1',
    conversationId: 'conversation-1',
    turnId: 'turn-1',
    role: 'activity',
    content: '',
    steps: [],
    position: 3,
    attachments: [],
    event: null,
    pendingMedia: null,
    reaction: null,
    botReaction: null,
    createdAt: new Date('2026-12-01T08:00:00.000Z'),
    updatedAt: new Date('2026-12-01T08:00:01.000Z'),
    ...overrides,
  });
}

const visual = (): Visual => ({
  title: 'Costs',
  blocks: [{ type: 'markdown', text: 'Down **3%**' }],
});

function mailDraft(): Record<string, unknown> {
  return {
    saved: 'created',
    draftId: 'draft-1',
    link: 'https://mail.google.com/mail/#drafts/draft-1',
    mail: {
      kind: 'new',
      connectionId: '11111111-1111-4111-8111-111111111111',
      accountEmail: 'ana@example.com',
      from: { email: 'ana@example.com', name: null },
      to: ['bo@example.com'],
      cc: [],
      bcc: [],
      recipientsFromMail: false,
      subject: 'Invoice',
      body: 'Attached.',
      signature: true,
      original: null,
      threadId: null,
      attachments: [],
      draftId: null,
      draftMessageId: null,
    },
  };
}

const MAIL_DRAFT_JSON =
  '{"saved":"created","draftId":"draft-1","link":"https://mail.google.com/mail/#drafts/draft-1","mail":{"kind":"new","connectionId":"11111111-1111-4111-8111-111111111111","accountEmail":"ana@example.com","from":{"email":"ana@example.com","name":null},"to":["bo@example.com"],"cc":[],"bcc":[],"recipientsFromMail":false,"subject":"Invoice","body":"Attached.","signature":true,"original":null,"threadId":null,"attachments":[],"draftId":null,"draftMessageId":null}}';

/** A step with everything a call can keep, in the order jsonb hands it back. */
function fullStep(): Record<string, unknown> {
  return {
    outcome: { reason: 'Exit code 1', kind: 'failed', at: 1 },
    rateLimit: { resetAt: '2026-12-01T09:00:00.000Z', system: 'Gmail', code: 'MAIL_004' },
    visual: visual(),
    mailDraft: mailDraft(),
    allowedBy: 'Always allowed for acme/docs',
    subagents: [
      {
        durationMs: 9,
        cacheWriteTokens: 4,
        cacheReadTokens: 3,
        outputTokens: 2,
        inputTokens: 1,
        toolCalls: ['list_hosts'],
        result: 'ok',
        status: 'completed',
        task: 'Look',
      },
    ],
    sessionId: 'session-1',
    isError: true,
    output: 'done',
    input: { to: 'bo' },
    name: 'draft_mail',
    callId: 'call-1',
    unknownField: 1,
  };
}

const FULL_STEP_JSON = `{"callId":"call-1","name":"draft_mail","input":{"to":"bo"},"output":"done","isError":true,"sessionId":"session-1","subagents":[{"task":"Look","status":"completed","result":"ok","toolCalls":["list_hosts"],"inputTokens":1,"outputTokens":2,"cacheReadTokens":3,"cacheWriteTokens":4,"durationMs":9}],"allowedBy":"Always allowed for acme/docs","mailDraft":${MAIL_DRAFT_JSON},"visual":{"title":"Costs","blocks":[{"type":"markdown","text":"Down **3%**"}]},"rateLimit":{"system":"Gmail","resetAt":"2026-12-01T09:00:00.000Z"},"outcome":{"kind":"failed","reason":"Exit code 1"}}`;

const EMPTY_STEP_JSON =
  '{"callId":"","name":"","input":null,"output":null,"isError":false,"sessionId":null,"subagents":null,"allowedBy":null,"mailDraft":null,"visual":null,"rateLimit":null,"outcome":null}';

describe('a stored step', () => {
  it('reads, answers and stores as itself, its limit’s time as a date between', () => {
    const message = mapper().toDomain(record({ steps: [fullStep()] }));
    expect(message.steps[0]?.rateLimit).toEqual({
      system: 'Gmail',
      resetAt: new Date('2026-12-01T09:00:00.000Z'),
    });
    expect(JSON.stringify(message.steps)).toBe(`[${FULL_STEP_JSON}]`);
    expect(JSON.stringify(new BotMessageResponseMapper().toResponse(message).steps)).toBe(
      `[${FULL_STEP_JSON}]`,
    );
    expect(JSON.stringify(mapper().toPersistence(message).steps)).toBe(`[${FULL_STEP_JSON}]`);
  });

  it('from before a field was kept, or that holds something else there, has none', () => {
    const malformed = {
      output: 7,
      isError: 'true',
      sessionId: 7,
      subagents: {},
      allowedBy: true,
      mailDraft: { ...mailDraft(), saved: 'lost' },
      visual: { title: 'No blocks', blocks: [] },
      rateLimit: { system: 'Gmail', resetAt: 'soon' },
      outcome: { kind: 'lost', reason: 'x' },
    };
    const message = mapper().toDomain(record({ steps: [{}, malformed] }));
    const json = `[${EMPTY_STEP_JSON},${EMPTY_STEP_JSON}]`;
    expect(JSON.stringify(message.steps)).toBe(json);
    expect(JSON.stringify(new BotMessageResponseMapper().toResponse(message).steps)).toBe(json);
    expect(JSON.stringify(mapper().toPersistence(message).steps)).toBe(json);
  });

  it('is stored without the NUL Postgres refuses', () => {
    const step = {
      callId: 'c\u0000',
      name: 'read',
      input: { page: 'a\u0000b' },
      output: 'x\u0000',
    };
    const message = mapper().toDomain(record({ steps: [step] }));
    expect(mapper().toPersistence(message).steps[0]).toMatchObject({
      callId: 'c',
      input: { page: 'ab' },
      output: 'x',
    });
  });
});

describe('what a call’s data carried', () => {
  it('is the same visual from the column or from its JSON, and none when it is not one', () => {
    const read = { title: 'Costs', blocks: [{ type: 'markdown', text: 'Down **3%**' }] };
    expect(toVisual(visual())).toEqual(read);
    expect(toVisual(JSON.stringify(visual()))).toEqual(read);
    for (const other of [undefined, null, '', '{not json', 'null', [], { title: 'x' }]) {
      expect(toVisual(other)).toBeNull();
    }
  });

  it('is the same mail draft from the column or from its JSON, and none when it is not one', () => {
    expect(JSON.stringify(toMailDraft(mailDraft()))).toBe(MAIL_DRAFT_JSON);
    expect(JSON.stringify(toMailDraft(JSON.stringify(mailDraft())))).toBe(MAIL_DRAFT_JSON);
    const linkless = { ...mailDraft(), link: 'not a link' };
    for (const other of [undefined, null, '', '{not json', 'null', {}, linkless]) {
      expect(toMailDraft(other)).toBeNull();
    }
  });

  it('is a delegate’s runs with what it can read of each, dropping what is no run', () => {
    const runs = toSubagentRuns([
      null,
      'Look',
      { status: 'completed' },
      { task: 'Look', status: 'timed_out', result: 7, toolCalls: 'list_hosts', inputTokens: '5' },
    ]);
    expect(JSON.stringify(runs)).toBe(
      '[{"task":"Look","status":"timed_out","result":"","toolCalls":[],"inputTokens":0,"outputTokens":0,"cacheReadTokens":0,"cacheWriteTokens":0,"durationMs":0}]',
    );
    expect(toSubagentRuns([])).toEqual([]);
    expect(toSubagentRuns('{}')).toBeNull();
    expect(toSubagentRuns(null)).toBeNull();
  });

  it('is the images it stored, dropping one the chat cannot draw', () => {
    const images = [
      { name: 'a.png', sizeBytes: 10, mimeType: 'image/png', id: 'image-1', url: 'x' },
      { id: 'image-2', mimeType: 'image/webp' },
      { id: 'image-3', mimeType: 'image/svg+xml' },
      { mimeType: 'image/png' },
      null,
      'image-4',
    ];
    expect(JSON.stringify(toShownImages(JSON.stringify(images)))).toBe(
      '[{"id":"image-1","mimeType":"image/png","sizeBytes":10,"name":"a.png"},{"id":"image-2","mimeType":"image/webp","sizeBytes":0,"name":""}]',
    );
    for (const other of [undefined, '', '{not json', '{}', 'null']) {
      expect(toShownImages(other)).toEqual([]);
    }
  });
});

describe('a stored message', () => {
  const photo = () => ({ name: 'a.png', sizeBytes: 10, mimeType: 'image/png', id: 'image-1' });

  it('answers the chat with its words, its images and its reactions, and no row’s own fields', () => {
    const message = mapper().toDomain(
      record({
        role: 'user',
        content: 'Look',
        attachments: [photo(), { id: 'image-2', mimeType: 'image/tiff' }],
        reaction: '👍',
        botReaction: '👀',
      }),
    );
    const answer = JSON.stringify(new BotMessageResponseMapper().toResponse(message));
    expect(JSON.parse(answer)).toEqual({
      id: 'message-1',
      turnId: 'turn-1',
      role: 'user',
      content: 'Look',
      steps: [],
      event: null,
      attachments: [{ id: 'image-1', mimeType: 'image/png', sizeBytes: 10, name: 'a.png' }],
      reaction: '👍',
      botReaction: '👀',
      createdAt: '2026-12-01T08:00:00.000Z',
    });
  });

  it('is written back as it was read, its times left to the database', () => {
    const message = mapper().toDomain(
      record({
        role: 'user',
        content: 'Look',
        attachments: [photo()],
        pendingMedia: { quote: 'Three flights', kind: 'whatsapp_image', size: 1 },
        reaction: '👍',
      }),
    );
    expect({ ...mapper().toPersistence(message) }).toEqual({
      id: 'message-1',
      organizationId: 'org-1',
      botId: 'bot-1',
      conversationId: 'conversation-1',
      turnId: 'turn-1',
      role: 'user',
      content: 'Look',
      steps: [],
      position: 3,
      event: null,
      attachments: [{ id: 'image-1', mimeType: 'image/png', sizeBytes: 10, name: 'a.png' }],
      pendingMedia: { kind: 'whatsapp_image', quote: 'Three flights' },
      reaction: '👍',
      botReaction: null,
    });
  });

  it.each([
    ['none', null, null],
    ['a kind this version does not read', { kind: 'fax', quote: 'Hi' }, null],
    ['a quote of nothing', { kind: 'whatsapp_image', quote: ' ' }, { kind: 'whatsapp_image' }],
    ['a quote that is no text', { kind: 'whatsapp_image', quote: 7 }, { kind: 'whatsapp_image' }],
  ])('waits on media only it can read: %s', (_what, pendingMedia, read) => {
    const message = mapper().toDomain(record({ role: 'user', content: 'Hi', pendingMedia }));
    expect(message.pendingMedia).toStrictEqual(read);
  });

  it('is weighed by the summary with whether its turn is over', () => {
    const line = record({ role: 'assistant', content: 'Done' });
    expect(mapper().toSummarizable(line, 'completed')).toEqual({
      id: 'message-1',
      role: 'assistant',
      content: 'Done',
      steps: [],
      createdAt: new Date('2026-12-01T08:00:00.000Z'),
      turnEnded: true,
    });
    expect(mapper().toSummarizable(line, 'running').turnEnded).toBe(false);
    expect(mapper().toSummarizable(line, null).turnEnded).toBe(false);
    const outside = record({ role: 'event', turnId: null, content: 'x' });
    outside.event = { kind: 'compaction' };
    expect(mapper().toSummarizable(outside, null).turnEnded).toBe(true);
  });

  it('is a channel’s line by who said it', () => {
    expect(mapper().toChannelTurnLine({ role: 'activity', content: '' })).toEqual({
      role: 'activity',
      content: '',
    });
    expect(mapper().toChannelTurnLine({ role: 'event', content: 'x' })).toEqual({
      role: 'assistant',
      content: 'x',
    });
  });
});
