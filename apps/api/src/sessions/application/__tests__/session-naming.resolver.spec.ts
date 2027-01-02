import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { BotCompletionError } from '@oppenheimer/backend-agents';
import { Duration, systemClock, Time } from '@oppenheimer/backend-core';
import { LlmError, LlmService } from '@oppenheimer/backend-llm';
import { Option } from 'oxide.ts';
import { afterEach, describe, expect, it, type Mock, vi } from 'vitest';
import { testId } from '../../../__tests__/ids.spec-support';
import { utilityLlmFake } from '../../../bots/__tests__/bots-ports.spec-support';
import type { UtilityLlm } from '../../../bots/application/model-access/utility-llm.port';
import {
  type WorkSessionRepositoryFake,
  workSessionRepositoryFake,
} from '../../__tests__/session-repository.spec-support';
import { storedSession } from '../../__tests__/session-rows.spec-support';
import { sessionConversationResolverFake } from '../../__tests__/sessions-collaborators.spec-support';
import {
  sessionCloudChatRepositoryFake,
  sessionTranscriptFake,
} from '../../__tests__/sessions-ports.spec-support';
import type {
  CloudChatLine,
  SessionCloudChatRepositoryPort,
} from '../../database/session-cloud-chat.repository.port';
import type { WorkSessionRepositoryPort } from '../../database/work-session.repository.port';
import type { ConversationMark } from '../../domain/naming/session-name.policy';
import type { WorkSessionProps } from '../../domain/work-session.entity';
import { WorkSessionEventEntity } from '../../domain/work-session-event.entity';
import { SessionConversationResolver } from '../naming/session-conversation.resolver';
import { SessionNamingResolver } from '../naming/session-naming.resolver';
import type {
  SessionTranscriptOutcome,
  SessionTranscriptPort,
} from '../transcript/session-transcript.port';

/**
 * Model first, the prompt's own words when the model is not there or not quick:
 * either way a session with a first prompt stops being called by its slug.
 */
type NameSource = WorkSessionProps['nameSource'];

const session = (nameSource: NameSource = null) =>
  storedSession(testId('session-1'), { name: 'Fix the bug', nameSource });

/** A Claude Code cloud session whose chat its hook sends here. */
const cloudSession = (nameSource: NameSource = 'model') =>
  storedSession(testId('session-1'), {
    name: 'Fix the bug',
    nameSource,
    hostId: null,
    place: 'cloud',
    agentSessionId: 'cse_1',
  });

/** A provider's client that answers with the test's completion. */
class ScriptedLlm extends LlmService {
  readonly provider = 'openrouter';
  readonly complete: Mock<LlmService['complete']>;

  constructor(
    complete: LlmService['complete'],
    private readonly configured: boolean,
    readonly defaultModel: string,
  ) {
    super();
    this.complete = vi.fn(complete);
  }

  isConfigured(): boolean {
    return this.configured;
  }
}

const llm = (
  complete: LlmService['complete'],
  { configured = true, defaultModel = 'default-model' } = {},
) => new ScriptedLlm(complete, configured, defaultModel);

const answer = (text: string) => async () => ({
  text,
  model: 'a-small-model',
  provider: 'openrouter' as const,
  finishReason: 'stop',
  usage: null,
});

function config(values: Record<string, unknown> = {}): ConfigService {
  return new ConfigService({ 'sessions.namerTimeoutMs': 1_500, ...values });
}

function repository(lastMark: ConversationMark | null = null): WorkSessionRepositoryFake {
  const appended = { accepted: [], rejected: [], appended: [] };
  return workSessionRepositoryFake({
    appendEvents: async () => appended,
    appendEventsIf: async () => appended,
    appendConversationName: async () => true,
    findConversationNameMark: async () => Option(lastMark),
  });
}

/** Claude Code's transcript lines, as the runner hands them over. */
const line = (
  role: 'user' | 'assistant',
  content: unknown,
  flags: Record<string, boolean> = {},
  uuid = `${role}-${Math.random()}`,
) =>
  JSON.stringify({
    type: role,
    uuid,
    ...flags,
    message: { role, content },
  });

/** A conversation short enough that the read from its end holds all of it. */
function transcript(...entries: string[]) {
  const outcome: SessionTranscriptOutcome = {
    kind: 'page',
    page: { entries, from: 0, next: 5_000, atEnd: true, conversation: 'c1' },
  };
  return sessionTranscriptFake({ read: async () => outcome });
}

/** A cloud session's stored chat: the lines numbered from `first` on. */
function cloudChat(lines: string[], first = 0): SessionCloudChatRepositoryPort {
  const held: CloudChatLine[] = lines.map((line, index) => ({ seq: first + index, line }));
  return sessionCloudChatRepositoryFake({
    findLastLines: vi.fn(async (_org: string, _id: string, limit: number) => held.slice(-limit)),
    findLines: vi.fn(async (_org: string, _id: string, _from: number | undefined, limit: number) =>
      held.slice(0, limit),
    ),
  });
}

/** The runner's word on what the agent does now. */
const agentObserved = (state: string) =>
  WorkSessionEventEntity.createNew({
    occurredAt: new Date(),
    sessionId: testId('session-1'),
    seq: 1,
    idempotencyKey: 'run-1:1',
    source: 'runner',
    kind: 'agent.observed',
    payload: { state },
  });

const noTranscript = () => sessionTranscriptFake();

/** The workspace on automatic: the server's model when it has one, else none. */
const serverModel = (client: LlmService) =>
  utilityLlmFake({
    for: async () => (client.isConfigured() ? { llm: client, sampling: true } : null),
  });

function namer(
  sessions: WorkSessionRepositoryPort,
  transcripts: SessionTranscriptPort,
  client: LlmService,
  values: ConfigService,
  chat: SessionCloudChatRepositoryPort = cloudChat([]),
): SessionNamingResolver {
  return new SessionNamingResolver(
    sessions,
    new SessionConversationResolver(transcripts, chat),
    serverModel(client),
    values,
    systemClock,
  );
}

const resolverWith = (client: LlmService, values?: Record<string, unknown>) =>
  namer(repository(), noTranscript(), client, config(values));

describe('SessionNamingResolver.propose', () => {
  it('takes the model’s title, asked within the naming deadline', async () => {
    const client = llm(answer('<think>ok</think>\n"Wallet empty state."'));

    await expect(
      resolverWith(client, { 'sessions.namerModel': 'a-small-model' }).propose(
        session(),
        'the wallet list shows nothing when there are no wallets',
      ),
    ).resolves.toEqual({ name: 'Wallet empty state', source: 'model' });

    expect(client.complete).toHaveBeenCalledWith(
      expect.objectContaining({
        model: 'a-small-model',
        temperature: 0,
        messages: [
          {
            role: 'user',
            content:
              '<request>\nthe wallet list shows nothing when there are no wallets\n</request>',
          },
        ],
      }),
    );
    // The deadline covers finding the model too, so the call gets what is left of it.
    const { timeoutMs } = vi.mocked(client.complete).mock.calls[0][0];
    expect(timeoutMs).toBeGreaterThan(1_000);
    expect(timeoutMs).toBeLessThanOrEqual(1_500);
  });

  it('asks the provider’s default model when naming names none of its own', async () => {
    const client = llm(answer('A title'));
    await resolverWith(client).propose(session(), 'anything');
    expect(vi.mocked(client.complete).mock.calls[0][0].model).toBe('default-model');
  });

  it('falls back to the prompt’s own words when the model is not quick', async () => {
    const client = llm(async () => {
      throw new LlmError('timeout', 'openrouter', 'openrouter did not answer within 1500ms');
    });
    await expect(
      resolverWith(client).propose(
        session(),
        'can you fix the wallet list empty state on mobile please',
      ),
    ).resolves.toEqual({ name: 'Fix the wallet list empty state', source: 'prompt' });
  });

  it('falls back when the model answers with nothing usable', async () => {
    await expect(
      resolverWith(llm(answer('<think>hmm</think>'))).propose(session(), 'add dark mode'),
    ).resolves.toEqual({ name: 'Add dark mode', source: 'prompt' });
  });

  it('makes no call when no model names sessions here', async () => {
    const unconfigured = llm(answer('never'), { configured: false });
    await expect(resolverWith(unconfigured).propose(session(), 'add dark mode')).resolves.toEqual({
      name: 'Add dark mode',
      source: 'prompt',
    });
    expect(unconfigured.complete).not.toHaveBeenCalled();

    const noModel = llm(answer('never'), { defaultModel: '' });
    await resolverWith(noModel).propose(session(), 'add dark mode');
    expect(noModel.complete).not.toHaveBeenCalled();
  });

  it('names on the workspace’s own model, with no sampling settings, ahead of SESSION_NAMER_MODEL', async () => {
    const client = llm(answer('Wallet empty state'));
    const own: UtilityLlm = { llm: client, model: 'claude-haiku', sampling: false };
    const resolver = new SessionNamingResolver(
      repository(),
      sessionConversationResolverFake(),
      utilityLlmFake({ for: async () => own }),
      config({ 'sessions.namerModel': 'server-namer' }),
      systemClock,
    );

    await expect(resolver.propose(session(), 'the wallet is empty')).resolves.toEqual({
      name: 'Wallet empty state',
      source: 'model',
    });
    const request = vi.mocked(client.complete).mock.calls[0][0];
    expect(request.model).toBe('claude-haiku');
    expect(request).not.toHaveProperty('temperature');
    expect(request).not.toHaveProperty('maxTokens');
  });

  it('names from the prompt within the deadline when finding the model is slow', async () => {
    const client = llm(answer('never'));
    const stuck = utilityLlmFake({ for: () => new Promise(() => {}) });
    const resolver = new SessionNamingResolver(
      repository(),
      sessionConversationResolverFake(),
      stuck,
      config({ 'sessions.namerTimeoutMs': 20 }),
      systemClock,
    );

    const started = performance.now();
    await expect(resolver.propose(session(), 'add dark mode')).resolves.toEqual({
      name: 'Add dark mode',
      source: 'prompt',
    });
    expect(performance.now() - started).toBeLessThan(1_000);
    expect(client.complete).not.toHaveBeenCalled();
  });

  describe('the budget finding the model leaves the call', () => {
    const NOW = Date.parse('2026-12-23T12:00:00.000Z');

    afterEach(() => {
      vi.useRealTimers();
      vi.restoreAllMocks();
    });

    /** The model's budget when finding it took `elapsedMs` of 1500 and the wall clock stepped by `step`. */
    async function budgetAfter(elapsedMs: number, step = Duration.ZERO) {
      let monotonic = 0;
      vi.spyOn(performance, 'now').mockImplementation(() => monotonic);
      vi.useFakeTimers({ toFake: ['Date'], now: NOW });
      const client = llm(answer('A title'));
      const resolver = new SessionNamingResolver(
        repository(),
        sessionConversationResolverFake(),
        utilityLlmFake({
          for: async () => {
            monotonic += elapsedMs;
            vi.setSystemTime(Time.fromEpochMilliseconds(NOW).add(step).toDate());
            return { llm: client, sampling: true };
          },
        }),
        config(),
        systemClock,
      );
      const proposal = await resolver.propose(session(), 'add dark mode');
      return { source: proposal?.source, timeoutMs: client.complete.mock.calls[0]?.[0].timeoutMs };
    }

    // What breaks this: a budget read off the wall clock. Set on, it cancels a
    // call that had time left; set back, a create waits an hour for a title.
    it.each([
      ['set on an hour', Duration.hours(1)],
      ['set back an hour', Duration.hours(-1)],
    ])('is what is left of the deadline when the clock is %s', async (_, step) => {
      await expect(budgetAfter(400, step)).resolves.toEqual({ source: 'model', timeoutMs: 1_100 });
    });

    // `AbortSignal.timeout` refuses a fraction, which would lose every title.
    it('is whole milliseconds that never pass the deadline', async () => {
      await expect(budgetAfter(400.3)).resolves.toEqual({ source: 'model', timeoutMs: 1_099 });
    });

    it.each([
      [1_499, { source: 'model', timeoutMs: 1 }],
      [1_499.5, { source: 'prompt', timeoutMs: undefined }],
      [1_500, { source: 'prompt', timeoutMs: undefined }],
      [1_501, { source: 'prompt', timeoutMs: undefined }],
    ])('after %d ms of 1500 is %o', async (elapsed, expected) => {
      await expect(budgetAfter(elapsed)).resolves.toEqual(expected);
    });
  });

  it('sends the prompt nowhere when the workspace chose no model, and names it from its words', async () => {
    const client = llm(answer('never'));
    const off = utilityLlmFake({ for: async () => null });
    const resolver = new SessionNamingResolver(
      repository(),
      sessionConversationResolverFake(),
      off,
      config(),
      systemClock,
    );

    await expect(resolver.propose(session(), 'add dark mode')).resolves.toEqual({
      name: 'Add dark mode',
      source: 'prompt',
    });
    expect(off.for).toHaveBeenCalledWith('org-1', expect.any(Date));
    expect(client.complete).not.toHaveBeenCalled();
  });

  it('proposes nothing for a session somebody already named', async () => {
    const client = llm(answer('never'));
    await expect(
      resolverWith(client).propose(session('user'), 'add dark mode'),
    ).resolves.toBeNull();
    expect(client.complete).not.toHaveBeenCalled();
  });
});

describe('SessionNamingResolver.record', () => {
  it('records the proposal with who chose it, keyed on the prompt', async () => {
    const sessions = repository();
    const resolver = namer(sessions, noTranscript(), llm(answer('x')), config());

    await resolver.record(session(), { name: 'Add dark mode', source: 'prompt' }, 'cmd-1:prompt');

    expect(sessions.appendEvents).toHaveBeenCalledWith(expect.anything(), [
      {
        idempotencyKey: 'session.named:cmd-1:prompt',
        source: 'api',
        kind: 'session.named',
        payload: { name: 'Add dark mode', source: 'prompt' },
      },
    ]);
  });

  it('never fails the caller over a name it could not write', async () => {
    const sessions = repository();
    vi.mocked(sessions.appendEvents).mockRejectedValue(new Error('lock timeout'));
    const resolver = namer(sessions, noTranscript(), llm(answer('x')), config());

    await expect(
      resolver.record(session(), { name: 'Add dark mode', source: 'prompt' }, 'k'),
    ).resolves.toBeUndefined();
  });
});

/**
 * Once the person has asked a second thing, and each time the conversation has
 * doubled since, the title is written again from what they asked, unless they
 * named the session themselves.
 */
describe('SessionNamingResolver.nameFromBatch', () => {
  const answered = [agentObserved('idle')];

  const twoPrompts = () =>
    transcript(
      line('user', 'fix the bug'),
      line('assistant', [{ type: 'text', text: 'Which bug?' }]),
      line('user', [{ type: 'tool_result', tool_use_id: 't', content: 'ok' }]),
      line('user', '<command-name>/clear</command-name>'),
      line(
        'user',
        'the wallet list is empty on mobile when sk-ant-abcdefghijklmnopqrstuvwxyz is set',
      ),
    );

  it('renames a derived title from the person’s prompts and its current name, at the mark it read', async () => {
    const sessions = repository();
    const client = llm(answer('Wallet list empty on mobile'));
    const resolver = namer(sessions, twoPrompts(), client, config());

    await resolver.nameFromBatch(session('model'), answered);

    const request = vi.mocked(client.complete).mock.calls[0][0];
    const sent = request.messages[0].content;
    expect(sent).toContain('1. fix the bug');
    expect(sent).toContain('2. the wallet list is empty on mobile');
    expect(sent).toContain('<current-name>Fix the bug</current-name>');
    // Only what the person wrote leaves the host, with secrets taken out.
    expect(sent).not.toContain('Which bug?');
    expect(sent).not.toContain('/clear');
    expect(sent).not.toContain('sk-ant-');

    // The write is conditional under the session's lock on the name still
    // being derived and on no newer title (session-cloud-chat.integration.spec.ts).
    const [, event, mark] = vi.mocked(sessions.appendConversationName).mock.calls[0];
    expect(event).toEqual({
      // Keyed by the doubling it was made at (2^12 ≤ 5000 bytes < 2^13).
      idempotencyKey: 'session.named:conversation:c1:12',
      source: 'api',
      kind: 'session.named',
      payload: {
        name: 'Wallet list empty on mobile',
        source: 'conversation',
        extent: 5_000,
        conversation: 'c1',
      },
    });
    expect(mark).toEqual({ extent: 5_000, conversation: 'c1' });
  });

  it('counts only what the person typed: not an interruption, a caveat, a skill’s body or a subagent', async () => {
    const sessions = repository();
    const client = llm(answer('never'));
    const noise = transcript(
      line('user', 'fix the bug'),
      line('user', [{ type: 'text', text: '[Request interrupted by user]' }]),
      line(
        'user',
        'Caveat: The messages below were generated by the user while running local commands.',
      ),
      line('user', 'Base directory for this skill: /x\n\n# Review', { isMeta: true }),
      line('user', 'Search the repo for the wallet list', { isSidechain: true }),
      line('user', 'This session is being continued from a previous one.', {
        isCompactSummary: true,
      }),
    );
    await namer(sessions, noise, client, config()).nameFromBatch(session('model'), answered);
    expect(client.complete).not.toHaveBeenCalled();
    expect(sessions.appendConversationName).not.toHaveBeenCalled();
  });

  it('names a long conversation from its first and latest prompts, marking what was left out', async () => {
    const latest = ['three', 'four', 'five', 'six', 'seven'].map((text) => line('user', text));
    const reader = sessionTranscriptFake({
      read: vi
        .fn()
        .mockResolvedValueOnce({
          kind: 'page',
          page: { entries: latest, from: 90_000, next: 120_000, atEnd: true, conversation: 'c1' },
        })
        .mockResolvedValueOnce({
          kind: 'page',
          page: {
            entries: [line('user', 'one'), line('assistant', 'Ok.'), line('user', 'two')],
            from: 0,
            next: 4_000,
            atEnd: false,
            conversation: 'c1',
          },
        }),
    });
    const sessions = repository();
    const client = llm(answer('Seven'));
    await namer(sessions, reader, client, config()).nameFromBatch(session('model'), answered);

    expect(vi.mocked(reader.read).mock.calls.map((call) => call[2])).toEqual([
      { limit: 100 },
      { limit: 40, from: 'start' },
    ]);
    expect(vi.mocked(client.complete).mock.calls[0][0].messages[0].content).toBe(
      '<request>\n1. one\n\n2. two\n\n(…)\n\n3. four\n\n4. five\n\n5. six\n\n6. seven\n</request>\n\n<current-name>Fix the bug</current-name>',
    );
    expect(sessions.appendConversationName).toHaveBeenCalled();
  });

  it('counts an entry both reads found once, by its id', async () => {
    const two = line('user', 'two', {}, 'u-two');
    const reader = sessionTranscriptFake({
      read: vi
        .fn()
        .mockResolvedValueOnce({
          kind: 'page',
          page: {
            entries: [two, line('user', 'three')],
            from: 3_000,
            next: 6_000,
            atEnd: true,
            conversation: 'c1',
          },
        })
        .mockResolvedValueOnce({
          kind: 'page',
          page: {
            entries: [line('user', 'one'), two],
            from: 0,
            next: 4_000,
            atEnd: false,
            conversation: 'c1',
          },
        }),
    });
    const client = llm(answer('Three'));
    await namer(repository(), reader, client, config()).nameFromBatch(session('model'), answered);
    expect(vi.mocked(client.complete).mock.calls[0][0].messages[0].content).toContain(
      '<request>\n1. one\n\n2. two\n\n3. three\n</request>',
    );
  });

  it('keeps two prompts that only read alike, where the reads meet', async () => {
    const reader = sessionTranscriptFake({
      read: vi
        .fn()
        .mockResolvedValueOnce({
          kind: 'page',
          page: {
            entries: [line('user', 'continue')],
            from: 3_000,
            next: 6_000,
            atEnd: true,
            conversation: 'c1',
          },
        })
        .mockResolvedValueOnce({
          kind: 'page',
          page: {
            entries: [line('assistant', 'Restored.'), line('user', 'continue')],
            from: 0,
            next: 3_000,
            atEnd: false,
            conversation: 'c1',
          },
        }),
    });
    const client = llm(answer('Continue'));
    const sessions = repository();
    await namer(sessions, reader, client, config()).nameFromBatch(session('model'), answered);
    // Two prompts: the conversation is due, though both say the same thing.
    expect(vi.mocked(client.complete).mock.calls[0][0].messages[0].content).toContain(
      '1. continue\n\n2. continue',
    );
    expect(sessions.appendConversationName).toHaveBeenCalled();
  });

  it('counts a slash command with arguments as a prompt, as the runner does', async () => {
    const sessions = repository();
    const commands = transcript(
      line(
        'user',
        '<command-name>/review</command-name>\n<command-args>the auth module</command-args>',
      ),
      line('assistant', 'Reviewed.'),
      line('user', 'now fix what you found'),
    );
    const client = llm(answer('Auth module review fixes'));
    await namer(sessions, commands, client, config()).nameFromBatch(session('prompt'), answered);
    expect(vi.mocked(client.complete).mock.calls[0][0].messages[0].content).toContain(
      '1. /review the auth module',
    );
    expect(sessions.appendConversationName).toHaveBeenCalled();
  });

  it('names nothing when another conversation opened between the two reads', async () => {
    const reader = sessionTranscriptFake({
      read: vi
        .fn()
        .mockResolvedValueOnce({
          kind: 'page',
          page: {
            entries: [line('user', 'two')],
            from: 3_000,
            next: 6_000,
            atEnd: true,
            conversation: 'c1',
          },
        })
        .mockResolvedValueOnce({
          kind: 'page',
          page: {
            entries: [line('user', 'fresh start')],
            from: 0,
            next: 100,
            atEnd: true,
            conversation: 'c2',
          },
        }),
    });
    const sessions = repository();
    const client = llm(answer('never'));
    await namer(sessions, reader, client, config()).nameFromBatch(session('model'), answered);
    expect(client.complete).not.toHaveBeenCalled();
    expect(sessions.appendConversationName).not.toHaveBeenCalled();
  });

  it('waits for a second prompt before renaming', async () => {
    const sessions = repository();
    const client = llm(answer('never'));
    const onePrompt = transcript(line('user', 'fix the bug'), line('assistant', 'Done.'));
    await namer(sessions, onePrompt, client, config()).nameFromBatch(session('model'), answered);
    expect(client.complete).not.toHaveBeenCalled();
    expect(sessions.appendConversationName).not.toHaveBeenCalled();
  });

  it('leaves a conversation title until the conversation has doubled since', async () => {
    const sessions = repository({ extent: 4_500, conversation: 'c1' });
    const client = llm(answer('never'));
    await namer(sessions, twoPrompts(), client, config()).nameFromBatch(
      session('conversation'),
      answered,
    );
    // The end alone said it was not due: the start is never read, the model never asked.
    expect(client.complete).not.toHaveBeenCalled();
    expect(sessions.appendConversationName).not.toHaveBeenCalled();
  });

  it('titles a conversation title again once the conversation has doubled', async () => {
    const sessions = repository({ extent: 2_500, conversation: 'c1' });
    const client = llm(answer('Wallet list on mobile'));
    await namer(sessions, twoPrompts(), client, config()).nameFromBatch(
      session('conversation'),
      answered,
    );
    expect(sessions.appendConversationName).toHaveBeenCalled();
  });

  it('titles a conversation the agent opened afresh, however short', async () => {
    const sessions = repository({ extent: 900_000, conversation: 'an-older-one' });
    const client = llm(answer('Wallet list on mobile'));
    await namer(sessions, twoPrompts(), client, config()).nameFromBatch(
      session('conversation'),
      answered,
    );
    expect(sessions.appendConversationName).toHaveBeenCalled();
  });

  it('asks the model once when checks for one session overlap, as a cloud hook’s posts do', async () => {
    let answer_: (value: Awaited<ReturnType<LlmService['complete']>>) => void = () => {};
    const client = llm(
      () =>
        new Promise((resolve) => {
          answer_ = resolve;
        }),
    );
    const sessions = repository();
    const resolver = namer(sessions, twoPrompts(), client, config());
    const first = resolver.nameFromBatch(session('model'), answered);
    await vi.waitFor(() => expect(client.complete).toHaveBeenCalledTimes(1));
    // A second batch while the model is still thinking reads nothing and asks nothing.
    await resolver.nameFromBatch(session('model'), answered);
    answer_({
      text: 'Wallet list',
      model: 'm',
      provider: 'openrouter',
      finishReason: 'stop',
      usage: null,
    });
    await first;
    expect(client.complete).toHaveBeenCalledTimes(1);
    expect(sessions.appendConversationName).toHaveBeenCalledTimes(1);
  });

  it('titles nothing from one prompt when the conversation opened with other lines', async () => {
    const only = line('user', 'only prompt', {}, 'u-only');
    const reader = sessionTranscriptFake({
      read: vi
        .fn()
        .mockResolvedValueOnce({
          kind: 'page',
          page: {
            entries: [only, line('assistant', 'Done.')],
            from: 900,
            next: 6_000,
            atEnd: true,
            conversation: 'c1',
          },
        })
        .mockResolvedValueOnce({
          kind: 'page',
          page: {
            entries: [line('assistant', 'Session restored.'), only],
            from: 0,
            next: 1_200,
            atEnd: false,
            conversation: 'c1',
          },
        }),
    });
    const client = llm(answer('never'));
    const sessions = repository();
    await namer(sessions, reader, client, config()).nameFromBatch(session('model'), answered);
    expect(client.complete).not.toHaveBeenCalled();
    expect(sessions.appendConversationName).not.toHaveBeenCalled();
  });

  it('never reads the conversation of a session a person named', async () => {
    const reader = twoPrompts();
    const client = llm(answer('never'));
    await namer(repository(), reader, client, config()).nameFromBatch(session('user'), answered);
    expect(reader.read).not.toHaveBeenCalled();
    expect(client.complete).not.toHaveBeenCalled();
  });

  it('leaves the name when no model is configured', async () => {
    const reader = twoPrompts();
    const sessions = repository();
    await namer(
      sessions,
      reader,
      llm(answer('never'), { configured: false }),
      config(),
    ).nameFromBatch(session('prompt'), answered);
    expect(reader.read).not.toHaveBeenCalled();
    expect(sessions.appendConversationName).not.toHaveBeenCalled();
  });

  it('reads nothing while the agent is still working', async () => {
    const reader = twoPrompts();
    const working = [agentObserved('working')];
    await namer(repository(), reader, llm(answer('x')), config()).nameFromBatch(
      session('model'),
      working,
    );
    expect(reader.read).not.toHaveBeenCalled();
  });
});

/**
 * A Claude Code cloud session has no host to read: its conversation is the copy
 * its hook or the browser extension sent here, renamed by the same rule.
 */
describe('SessionNamingResolver.renameFromConversation, in the cloud', () => {
  it('renames a cloud session from its stored chat, marked by its lines', async () => {
    const chat = cloudChat([
      line('user', 'look at the PR'),
      line('assistant', 'Which one?'),
      line('user', 'the checkout button does nothing on Safari'),
    ]);
    const sessions = repository();
    const reader = noTranscript();
    const client = llm(answer('Checkout button on Safari'));

    await namer(sessions, reader, client, config(), chat).renameFromConversation(cloudSession());

    expect(reader.read).not.toHaveBeenCalled();
    expect(vi.mocked(client.complete).mock.calls[0][0].messages[0].content).toContain(
      '1. look at the PR\n\n2. the checkout button does nothing on Safari',
    );
    const [, event] = vi.mocked(sessions.appendConversationName).mock.calls[0];
    expect(event).toMatchObject({
      idempotencyKey: 'session.named:conversation:-:1',
      payload: { source: 'conversation', extent: 3, conversation: null },
    });
  });

  it('reads the start of a long chat only for the lines before its end', async () => {
    const lines = [
      line('user', 'one'),
      ...Array.from({ length: 300 }, () => line('assistant', 'working')),
      line('user', 'two'),
    ];
    const chat = cloudChat(lines);
    const client = llm(answer('Two'));
    await namer(repository(), noTranscript(), client, config(), chat).renameFromConversation(
      cloudSession(),
    );
    expect(vi.mocked(client.complete).mock.calls[0][0].messages[0].content).toContain(
      '<request>\n1. one\n\n(…)\n\n2. two\n</request>',
    );
  });

  it('reads the start of a chat whose end is all tool output', async () => {
    const lines = [
      line('user', 'one'),
      line('user', 'two'),
      ...Array.from({ length: 250 }, () => line('assistant', 'tool output')),
    ];
    const client = llm(answer('Two'));
    await namer(
      repository(),
      noTranscript(),
      client,
      config(),
      cloudChat(lines),
    ).renameFromConversation(cloudSession());
    expect(vi.mocked(client.complete).mock.calls[0][0].messages[0].content).toContain(
      '1. one\n\n2. two',
    );
  });

  it('titles nothing from one prompt and a long stretch of tool output after it', async () => {
    const lines = [
      line('user', 'one'),
      ...Array.from({ length: 350 }, () => line('assistant', 'tool output')),
    ];
    const client = llm(answer('never'));
    const sessions = repository();
    await namer(
      sessions,
      noTranscript(),
      client,
      config(),
      cloudChat(lines),
    ).renameFromConversation(cloudSession());
    // The unread middle is not taken for a second prompt.
    expect(client.complete).not.toHaveBeenCalled();
    expect(sessions.appendConversationName).not.toHaveBeenCalled();
  });

  it('parses no lines of a chat that has not doubled since its last title', async () => {
    const chat = cloudChat([line('user', 'one'), line('assistant', 'ok'), line('user', 'two')]);
    const client = llm(answer('never'));
    await namer(
      repository({ extent: 2, conversation: null }),
      noTranscript(),
      client,
      config(),
      chat,
    ).renameFromConversation(cloudSession());
    // One line read, to learn how far it has gone; nothing more.
    expect(vi.mocked(chat.findLastLines).mock.calls).toEqual([['org-1', 'session-1', 1]]);
    expect(client.complete).not.toHaveBeenCalled();
  });

  it('leaves a cloud session a person named', async () => {
    const chat = cloudChat([line('user', 'one'), line('user', 'two')]);
    const client = llm(answer('never'));
    await namer(repository(), noTranscript(), client, config(), chat).renameFromConversation(
      cloudSession('user'),
    );
    expect(chat.findLastLines).not.toHaveBeenCalled();
    expect(client.complete).not.toHaveBeenCalled();
  });
});

/**
 * What a title the model did not give logs: one warning, naming the session by
 * its id and the refusal by its kind. What breaks this: the provider's answer,
 * which can repeat the prompt it was sent, in the record.
 */
describe('what naming a session logs', () => {
  const PROMPT = 'fix the payroll export for Ana';
  const warnings = () => vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  afterEach(() => vi.restoreAllMocks());

  it.each([
    {
      stack: 'the deployment’s LLM',
      error: new LlmError('http', 'openrouter', `openrouter answered 400: ${PROMPT}`, 400),
      logged: { error: 'http', status: 400 },
    },
    {
      stack: 'a workspace’s own provider',
      error: new BotCompletionError(`refused: ${PROMPT}`, 'usage_limit'),
      logged: { error: 'usage_limit' },
    },
  ])(
    'warns once with the kind of the refusal, not its words, on $stack',
    async ({ error, logged }) => {
      const warn = warnings();
      const client = llm(async () => {
        throw error;
      });

      await namer(repository(), noTranscript(), client, config()).propose(session(), PROMPT);

      expect(warn.mock.calls).toStrictEqual([
        [
          {
            message: 'No model title; naming the session from its prompt',
            sessionId: 'session-1',
            ...logged,
          },
        ],
      ]);
    },
  );

  it('warns once with the session and the fault when the name could not be written', async () => {
    const warn = warnings();
    const sessions = repository();
    vi.mocked(sessions.appendEvents).mockRejectedValue(new Error('lock timeout'));

    await namer(sessions, noTranscript(), llm(answer('x')), config()).record(
      session(),
      { name: 'Payroll for Ana', source: 'prompt' },
      'k',
    );

    expect(warn.mock.calls).toStrictEqual([
      [{ message: 'Naming a session failed', sessionId: 'session-1', error: 'lock timeout' }],
    ]);
  });

  it('logs nothing for a session the model named', async () => {
    const warn = warnings();
    await namer(repository(), noTranscript(), llm(answer('A title')), config()).propose(
      session(),
      PROMPT,
    );
    expect(warn).not.toHaveBeenCalled();
  });
});
