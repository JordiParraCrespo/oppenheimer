import type { BotStepCauseResponseDto } from '@oppenheimer/api-client';
import { describe, expect, it } from 'vitest';
import { toMessage } from '../bot-conversation.mappers';

/**
 * Why a call failed, off the wire. What breaks this: the code lost on the way,
 * so a Spanish chat says it in English, or a code from a newer API drawn as a
 * key instead of the words that came with it.
 */
describe('toMessage', () => {
  const cause = { code: 'exitCode', values: { exit: '1' } };
  const message = (sent: BotStepCauseResponseDto) =>
    toMessage({
      id: 'm1',
      turnId: 't1',
      role: 'activity',
      content: '',
      createdAt: '2026-12-31T10:00:00.000Z',
      attachments: [],
      reaction: null,
      botReaction: null,
      steps: [
        {
          callId: 'c1',
          name: 'run',
          input: {},
          output: null,
          isError: false,
          sessionId: null,
          subagents: null,
          allowedBy: null,
          mailDraft: null,
          visual: null,
          rateLimit: null,
          outcome: { kind: 'failed', reason: 'why', cause: sent },
        },
      ],
      event: {
        kind: 'approval',
        outcome: 'failed',
        tool: 'run',
        summary: 'Run it',
        sessionId: null,
        reason: 'why',
        cause: sent,
      },
    });

  it('keeps why a step and an approved call failed, as a code beside the words', () => {
    const { steps, event } = message(cause);
    expect(steps[0]?.outcome).toEqual({ kind: 'failed', reason: 'why', cause });
    expect(event).toMatchObject({ reason: 'why', cause });
  });

  it('leaves the words alone for a code it does not know', () => {
    const { steps, event } = message({ code: 'fromTomorrow', values: {} });
    expect(steps[0]?.outcome).toEqual({ kind: 'failed', reason: 'why', cause: undefined });
    expect(event).toMatchObject({ reason: 'why', cause: undefined });
  });
});
