import { BotMessageEntity } from '@oppenheimer/frontend-consumer';
import { describe, expect, it } from 'vitest';
import { echoTranslator } from '@/__tests__/support/echo-translator';
import {
  type ChatExportWords,
  chatExportChunk,
  chatExportFilename,
  chatExportHeader,
} from '../screens/bot-profile/bot-chat-history/lib/chat-export';

/**
 * The Markdown an export downloads, one piece per message as the export
 * streams in: who said what and when, the bot's tool calls one line each in
 * the chat's words, an event as Oppenheimer's line, another bot's message or
 * answer under its name, and the file named after
 * the bot and the day. A `t` that echoes its key and values stands in for the
 * catalog, so the spec reads which words were asked for.
 */
const t = echoTranslator((key, values) =>
  values ? `${key}(${Object.values(values).join(',')})` : key,
);
const at = (minute: number) => new Date(2026, 9, 15, 10, minute);
const words: ChatExportWords = {
  botName: 'Release Bot',
  formatTime: (date) => `10:${String(date.getMinutes()).padStart(2, '0')}`,
  formatDay: (date) => date.toISOString().slice(0, 10),
  t,
};

function message(
  role: BotMessageEntity['role'],
  content: string,
  minute: number,
  extra: Partial<Pick<BotMessageEntity, 'steps' | 'event'>> = {},
): BotMessageEntity {
  return new BotMessageEntity(
    `m-${minute}`,
    't-1',
    role,
    content,
    extra.steps ?? [],
    at(minute),
    extra.event ?? null,
  );
}

/** A call that answered without an error, whatever became of it. */
const HOST_CALL = {
  output: 'ok',
  isError: false,
  sessionId: null,
  subagents: null,
  allowedBy: null,
  mailDraft: null,
  visual: null,
  rateLimit: null,
} as const;

describe('chatExportHeader and chatExportChunk', () => {
  it('open on the bot’s name, then give each message its author and time', () => {
    const file =
      chatExportHeader(words, at(30)) +
      chatExportChunk(message('user', 'What is staging?', 1), words) +
      chatExportChunk(message('assistant', 'Staging is devbox.\n', 2), words);
    expect(file).toBe(
      [
        '# Release Bot',
        '',
        '_bots.settings.profile.exportedAt(10:30)_',
        '',
        '**bots.settings.profile.you** · 10:01',
        '',
        'What is staging?',
        '',
        '**Release Bot** · 10:02',
        '',
        'Staging is devbox.',
        '',
      ].join('\n'),
    );
  });

  it('condense a run of tool calls to one line each, a failed one marked', () => {
    const chunk = chatExportChunk(
      message('activity', '', 3, {
        steps: [
          {
            callId: 'a',
            name: 'WebSearch',
            input: { query: 'bun vs node' },
            output: '',
            isError: false,
            sessionId: null,
            subagents: null,
            allowedBy: null,
            mailDraft: null,
            visual: null,
            rateLimit: null,
            outcome: null,
          },
          {
            callId: 'b',
            name: 'TodoWrite',
            input: {},
            output: '',
            isError: false,
            sessionId: null,
            subagents: null,
            allowedBy: null,
            mailDraft: null,
            visual: null,
            rateLimit: null,
            outcome: null,
          },
          {
            callId: 'c',
            name: 'read_document',
            input: { name: 'soul' },
            output: 'no',
            isError: true,
            sessionId: null,
            subagents: null,
            allowedBy: null,
            mailDraft: null,
            visual: null,
            rateLimit: null,
            outcome: null,
          },
          {
            callId: 'd',
            name: 'archive_mail',
            input: {},
            output: 'MAIL_008: Gmail is limiting our requests',
            isError: false,
            sessionId: null,
            subagents: null,
            allowedBy: null,
            mailDraft: null,
            visual: null,
            rateLimit: { system: 'Gmail', resetAt: at(5) },
            outcome: null,
          },
          {
            ...HOST_CALL,
            callId: 'e',
            name: 'run_command',
            input: { argv: ['sh', '-c', 'pnpm build\npnpm test'] },
            outcome: { kind: 'failed', reason: 'Exit code 1' },
          },
          {
            ...HOST_CALL,
            callId: 'f',
            name: 'run_command',
            input: { argv: ['git', 'push'] },
            outcome: { kind: 'asked', reason: null },
          },
          {
            ...HOST_CALL,
            callId: 'h',
            name: 'web_fetch',
            input: { url: 'https://bun.sh' },
            outcome: { kind: 'asked', reason: null },
          },
          {
            ...HOST_CALL,
            callId: 'g',
            name: 'web_fetch',
            input: { url: 'https://www.bun.sh/docs' },
            outcome: null,
          },
        ],
      }),
      words,
    );
    expect(chunk).toBe(
      [
        '',
        '**Release Bot** · 10:03',
        '',
        '- common.chat.tools.done.searchFor(bun vs node)',
        '- common.chat.tools.done.plan',
        '- Read document soul (common.chat.tools.failed: no)',
        '- Archive mail (bots.chat.activity.stepLimited(Gmail,10:05))',
        // A list item holds one line, so a command's second one is left out.
        "- common.chat.tools.done.command sh -c 'pnpm build (common.chat.tools.failed: Exit code 1)",
        '- bots.chat.activity.asked.command git push',
        '- bots.chat.activity.asked.page bun.sh',
        '- common.chat.tools.done.page bun.sh/docs',
        '',
      ].join('\n'),
    );
  });

  it('write a delegate call with a line under it per subagent and how it ended, and why when it failed', () => {
    const run = (task: string, status: 'completed' | 'timed_out') => ({
      task,
      status,
      result: '',
      toolCalls: [],
      inputTokens: 0,
      outputTokens: 0,
      durationMs: 0,
    });
    const chunk = chatExportChunk(
      message('activity', '', 3, {
        steps: [
          {
            callId: 'a',
            name: 'delegate',
            input: { tasks: [{ task: 'Check #12' }, { task: 'Check #13' }] },
            output: '2 subagents ran',
            isError: false,
            sessionId: null,
            subagents: [
              run('Check #12', 'completed'),
              {
                ...run('Check #13', 'timed_out'),
                cause: { code: 'timeLimit' as const, values: {} },
              },
            ],
            allowedBy: null,
            mailDraft: null,
            visual: null,
            rateLimit: null,
            outcome: null,
          },
        ],
      }),
      words,
    );
    expect(chunk).toContain(
      [
        '- common.chat.tools.group.agents(2)',
        '  - Check #12 (bots.chat.activity.subagent.completed)',
        '  - Check #13 (bots.chat.activity.subagent.timed_out: bots.chat.cause.timeLimit)',
      ].join('\n'),
    );
  });

  it('write an event as Oppenheimer’s line, from its fields rather than its words to the bot', () => {
    const chunk = chatExportChunk(
      message('event', 'The owner approved sessions_start.', 4, {
        event: {
          kind: 'approval',
          outcome: 'denied',
          tool: 'sessions_start',
          summary: 'Start it',
          sessionId: null,
        },
      }),
      words,
    );
    expect(chunk).toContain(
      '**bots.settings.profile.oppenheimer** · 10:04\n\nbots.chat.event.denied(Start it)',
    );
    expect(chunk).not.toContain('The owner approved');
  });

  it('write answered questions as the line and each question with its answer, never the fenced words', () => {
    const chunk = chatExportChunk(
      message('event', '<answers>\n- Which repository?\n  Answer: acme/api\n</answers>', 4, {
        event: {
          kind: 'question',
          outcome: 'answered',
          summary: 'Which repository?',
          answers: [{ question: 'Which repository?', answer: 'acme/api' }],
        },
      }),
      words,
    );
    expect(chunk).toContain(
      'bots.chat.question.answered(Which repository?)\n- Which repository? acme/api',
    );
    expect(chunk).not.toContain('<answers>');
  });

  it('write another bot’s message or answer under that bot’s name, with its words', () => {
    const asked = message('event', 'Which task is PR 412?', 5, {
      event: { kind: 'bot_message', fromBotId: 'b1', fromBotName: 'Ada', expectsReply: true },
    });
    const answered = message('event', 'Task 7.', 6, {
      event: { kind: 'bot_reply', fromBotId: 'b2', fromBotName: 'Grace', outcome: 'answered' },
    });
    expect(chatExportChunk(asked, words)).toBe('\n**Ada** · 10:05\n\nWhich task is PR 412?\n');
    expect(chatExportChunk(answered, words)).toBe('\n**Grace** · 10:06\n\nTask 7.\n');
  });

  // What breaks this: "It failed" in the export, and the why only on the screen.
  it('say why an approved call failed, under its line', () => {
    const failed = message('event', 'Ana approved a call', 5, {
      event: {
        kind: 'approval',
        outcome: 'failed',
        tool: 'run_on_host',
        summary: 'Run pnpm test',
        sessionId: null,
        stage: 'finished',
        reason: 'Exit code 1',
        cause: { code: 'exitCode', values: { exit: '1' } },
      },
    });
    expect(chatExportChunk(failed, words)).toContain('(Run pnpm test)\nbots.chat.cause.exitCode');
    const ran = message('event', 'Ana approved a call', 5, {
      event: {
        kind: 'approval',
        outcome: 'approved',
        tool: 'run_on_host',
        summary: 'Run pnpm test',
        sessionId: null,
        stage: 'finished',
      },
    });
    expect(chatExportChunk(ran, words).endsWith('(Run pnpm test)\n')).toBe(true);
  });

  it('say the day a month’s free calls come back as a date', () => {
    const cause = {
      code: 'freeSearchesUsed' as const,
      values: { day: '2027-01-01T08:00:00.000Z' },
    };
    const spent = message('event', 'Ana approved a call', 5, {
      event: {
        kind: 'approval',
        outcome: 'failed',
        tool: 'places_search',
        summary: 'Search',
        sessionId: null,
        cause,
      },
    });
    expect(chatExportChunk(spent, words)).toContain('bots.chat.cause.freeSearchesUsed(2027-01-01)');
  });

  // What breaks this: a limit's instant in the file as it is stored, in UTC.
  it('say until when a limit stopped an approved call, at the reader’s time', () => {
    const until = at(42).toISOString();
    const limited = message('event', 'Ana approved a call', 5, {
      event: {
        kind: 'approval',
        outcome: 'failed',
        tool: 'mail_send',
        summary: 'Send it',
        sessionId: null,
        cause: { code: 'rateLimited', values: { system: 'Gmail', until } },
      },
    });
    expect(chatExportChunk(limited, words)).toContain('bots.chat.cause.rateLimited(Gmail,10:42)');
  });

  it('leave out a message with nothing to say', () => {
    expect(chatExportChunk(message('assistant', '  ', 5), words)).toBe('');
  });
});

describe('chatExportFilename', () => {
  it('names the file after the bot as a slug and the local day', () => {
    expect(chatExportFilename('Release Bot', new Date(2026, 9, 5, 23, 59))).toBe(
      'release-bot-chat-2026-10-05.md',
    );
    expect(chatExportFilename('  Árbol / Ñu!  ', new Date(2026, 0, 1))).toBe(
      'arbol-nu-chat-2026-01-01.md',
    );
    expect(chatExportFilename('🤖', new Date(2026, 0, 1))).toBe('bot-chat-2026-01-01.md');
  });
});
