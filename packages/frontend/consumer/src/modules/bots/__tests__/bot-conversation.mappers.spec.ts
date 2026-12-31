import type { BotStepCauseResponseDto } from '@oppenheimer/api-client';
import { describe, expect, it } from 'vitest';
import { toApproval, toMessage } from '../bot-conversation.mappers';
import { stepFailure } from '../chat/step-outcome';

/**
 * Why a call failed, off the wire. What breaks this: the code lost on the way,
 * so a Spanish chat says it in English, or a code from a newer API drawn as a
 * key instead of the words that came with it.
 */
describe('toMessage', () => {
  const cause: BotStepCauseResponseDto = {
    code: 'hostRefused',
    values: { host: 'build-02' },
    because: { code: 'EXEC_002', values: {} },
  };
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
          subagents: [
            {
              task: 'Look',
              status: 'timed_out',
              result: '',
              cause: sent,
              toolCalls: [],
              inputTokens: 0,
              outputTokens: 0,
              durationMs: 90_000,
            },
          ],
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
    expect(steps[0]?.subagents?.[0]).toMatchObject({ status: 'timed_out', cause });
  });

  it('says a call that ended with an error as its code, beside its first line', () => {
    const outcome = message(cause).steps[0]?.outcome ?? null;
    expect(stepFailure({ isError: true, output: 'One\nTwo', outcome })).toEqual({
      reason: 'One',
      cause,
    });
    expect(stepFailure({ isError: true, output: 'One\nTwo', outcome: null })).toEqual({
      reason: 'One',
      cause: undefined,
    });
  });

  it('leaves the words alone for a code it does not know', () => {
    const { steps, event } = message({
      // An API newer than this client.
      code: 'fromTomorrow' as BotStepCauseResponseDto['code'],
      values: {},
    });
    expect(steps[0]?.outcome).toEqual({ kind: 'failed', reason: 'why', cause: undefined });
    expect(event).toMatchObject({ reason: 'why', cause: undefined });
    expect(steps[0]?.subagents?.[0]?.cause).toBeUndefined();
  });
});

describe('toApproval', () => {
  // What breaks this: a card that draws the API's English over its code, or
  // one that fails to read for a code of a newer API.
  it.each([
    ['one it knows', 'rulesUnchecked', { code: 'rulesUnchecked', values: {} }],
    ['one of a newer API', 'fromTomorrow', undefined],
  ])('reads why a card asks as a code beside its words: %s', (_name, code, reviewCause) => {
    const { details } = toApproval({
      id: 'a1',
      turnId: 't1',
      tool: 'run_command',
      input: {},
      summary: 'Run it',
      status: 'pending',
      result: null,
      note: null,
      subjectKind: null,
      subjectLabel: null,
      sharesOutside: false,
      reviewNote: 'Your rules could not be checked just now, so this asks.',
      reviewCause: { code: code as BotStepCauseResponseDto['code'], values: {} },
      reaches: ['once'],
      availableDecisions: ['approve'],
      reach: null,
      decidedByUserId: null,
      decidedAt: null,
      createdAt: '2026-12-31T10:00:00.000Z',
    });
    expect(details.reviewNote).toBe('Your rules could not be checked just now, so this asks.');
    expect(details.reviewCause).toEqual(reviewCause);
  });
});
