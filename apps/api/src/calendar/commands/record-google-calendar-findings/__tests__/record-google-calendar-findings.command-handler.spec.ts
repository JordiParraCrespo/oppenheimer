import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { calendarConnectionRepositoryFake } from '../../../__tests__/calendar-ports.spec-support';
import { CalendarConnectionEntity } from '../../../domain/calendar-connection.entity';
import { RecordGoogleCalendarFindingsCommand } from '../record-google-calendar-findings.command';
import { RecordGoogleCalendarFindingsCommandHandler } from '../record-google-calendar-findings.command-handler';

/**
 * What a read of Google teaches, written: a dropped grant marks its row, and a
 * row kept without a subject gets it. That a reconnect made meanwhile stays is
 * `calendar.integration.spec.ts`'s.
 */
const account = (accountSubject: string | null) =>
  CalendarConnectionEntity.connect({
    organizationId: randomUUID(),
    userId: randomUUID(),
    accountEmail: 'ana@work.example',
    accountSubject,
    colorIndex: 0,
    refreshTokenSealed: Buffer.from('sealed'),
    scopes: [],
  });

describe('RecordGoogleCalendarFindingsCommandHandler', () => {
  afterEach(() => vi.restoreAllMocks());

  it('marks the account whose grant is gone, and keys the one with no subject', async () => {
    const [gone, legacy] = [account('sub-gone'), account(null)];
    const connections = calendarConnectionRepositoryFake({
      markRevoked: async () => undefined,
      fillSubject: async () => undefined,
    });

    await new RecordGoogleCalendarFindingsCommandHandler(connections).execute(
      new RecordGoogleCalendarFindingsCommand({
        findings: [
          { kind: 'revoked', connection: gone },
          { kind: 'identified', connection: legacy, accountSubject: 'sub-legacy' },
        ],
      }),
    );

    expect(connections.markRevoked).toHaveBeenCalledExactlyOnceWith(gone);
    expect(connections.fillSubject).toHaveBeenCalledExactlyOnceWith(legacy, 'sub-legacy');
  });

  // What breaks this: a person's calendar refused because a row could not be keyed.
  it('logs an account it could not key, and fails on nothing', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const legacy = account(null);
    const connections = calendarConnectionRepositoryFake({
      fillSubject: async () => {
        throw new Error('connection reset');
      },
    });

    await expect(
      new RecordGoogleCalendarFindingsCommandHandler(connections).execute(
        new RecordGoogleCalendarFindingsCommand({
          findings: [{ kind: 'identified', connection: legacy, accountSubject: 'sub-legacy' }],
        }),
      ),
    ).resolves.toBeUndefined();

    expect(warn).toHaveBeenCalledExactlyOnceWith({
      message: 'Google Calendar account left without its subject',
      connectionId: legacy.id,
      error: expect.stringContaining('connection reset'),
    });
  });
});
