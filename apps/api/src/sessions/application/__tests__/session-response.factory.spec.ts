import { FakeClock, Time } from '@oppenheimer/backend-core';
import type { UserId } from '@oppenheimer/shared';
import { describe, expect, it } from 'vitest';
import { testId } from '../../../__tests__/ids.spec-support';
import { storedSession } from '../../__tests__/session-rows.spec-support';
import { sessionMuteRepositoryFake } from '../../__tests__/sessions-ports.spec-support';
import { WorkSessionResponseMapper } from '../../dtos/work-session-response.mapper';
import { SessionResponseFactory } from '../session-response.factory';

/**
 * Sessions as the person asking reads them. What breaks it: a page that loses
 * its rows or marks a session muted for the wrong person, or a prompt answered
 * without the place it took in the log.
 */
const READER = { userId: testId<UserId>('user-1') };

function setup(mutedIds: string[] = []) {
  const mutes = sessionMuteRepositoryFake({ mutedAmong: async () => new Set(mutedIds) });
  const factory = new SessionResponseFactory(
    new WorkSessionResponseMapper(),
    30,
    mutes,
    new FakeClock(Time.fromDate(new Date('2026-12-07T09:00:00Z'))),
  );
  return { factory, mutes };
}

describe('SessionResponseFactory', () => {
  it('answers a page in its order, with the reader’s mutes read once', async () => {
    const { factory, mutes } = setup(['s-2']);
    const page = await factory.toPageResponse(READER, {
      data: [storedSession(testId('s-1')), storedSession(testId('s-2'))],
      limit: 20,
      nextCursor: null,
    });

    expect(page.data.map((session) => [session.id, session.muted])).toEqual([
      ['s-1', false],
      ['s-2', true],
    ]);
    expect(page.meta).toEqual({ limit: 20, nextCursor: null });
    expect(mutes.mutedAmong.mock.calls).toEqual([['user-1', ['s-1', 's-2']]]);
  });

  it('answers a sent prompt with its place in the log, beside the session', async () => {
    const { factory } = setup();
    const session = storedSession(testId('s-1'));

    expect(await factory.toSentPrompt(READER, session, 7)).toStrictEqual({
      seq: 7,
      session: await factory.toResponse(READER, session),
    });
  });
});
