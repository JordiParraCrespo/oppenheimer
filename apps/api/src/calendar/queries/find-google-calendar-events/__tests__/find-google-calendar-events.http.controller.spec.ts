import { randomUUID } from 'node:crypto';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { AppError } from '@oppenheimer/backend-core';
import { describe, expect, it, vi } from 'vitest';
import { commandBusFake, queryBusFake } from '../../../../__tests__/nest-fakes.spec-support';
import { RecordGoogleCalendarFindingsCommand } from '../../../commands/record-google-calendar-findings/record-google-calendar-findings.command';
import { CalendarErrors } from '../../../domain/calendar.errors';
import { CalendarConnectionEntity } from '../../../domain/calendar-connection.entity';
import { CalendarEventResponseMapper } from '../../../dtos/calendar-event-response.mapper';
import { FindGoogleCalendarEventsHttpController } from '../find-google-calendar-events.http.controller';
import type { GoogleCalendarEventsRead } from '../find-google-calendar-events.query';

/**
 * The read answers, a command writes. What breaks if this regresses: an account
 * whose grant is gone is asked again on every read, also when a quota stopped
 * the others, or what the read learned of an account reaches the client.
 */
const scope: AccessScope = {
  userId: randomUUID(),
  organizationId: randomUUID(),
  teamIds: [],
  grants: new Map(),
  bypass: false,
};
const range = { from: '2026-10-01', to: '2026-10-31', timeZone: 'Europe/Madrid' };
const gone = CalendarConnectionEntity.connect({
  organizationId: randomUUID(),
  userId: scope.userId,
  accountEmail: 'ana@work.example',
  accountSubject: 'sub-work',
  colorIndex: 0,
  refreshTokenSealed: Buffer.from('sealed'),
  scopes: [],
});

function build(read: Partial<GoogleCalendarEventsRead>) {
  const answer = { events: [], accounts: [], findings: [], limited: null, ...read };
  const execute = vi.fn(async (_command: RecordGoogleCalendarFindingsCommand) => undefined);
  const controller = new FindGoogleCalendarEventsHttpController(
    queryBusFake(async () => answer),
    commandBusFake(execute),
    new CalendarEventResponseMapper(),
  );
  return { execute, list: () => controller.list(scope, range) };
}

describe('FindGoogleCalendarEventsHttpController', () => {
  it('has what the read found written, and answers only the events and the accounts', async () => {
    const accounts = [{ id: gone.id, status: 'revoked' as const, stoppedShort: false }];
    const { execute, list } = build({
      accounts,
      findings: [{ kind: 'revoked', connection: gone }],
    });

    await expect(list()).resolves.toEqual({ events: [], accounts });

    const [command] = execute.mock.calls[0];
    expect(command).toBeInstanceOf(RecordGoogleCalendarFindingsCommand);
    expect(command.findings).toEqual([{ kind: 'revoked', connection: gone }]);
  });

  it('writes nothing after a read that found nothing', async () => {
    const { execute, list } = build({});

    await list();

    expect(execute).not.toHaveBeenCalled();
  });

  it('answers CALENDAR_010 once what was found is written', async () => {
    const { execute, list } = build({
      findings: [{ kind: 'revoked', connection: gone }],
      limited: new AppError(CalendarErrors.GOOGLE_RATE_LIMITED),
    });

    await expect(list()).rejects.toMatchObject({ code: 'CALENDAR_010' });
    expect(execute).toHaveBeenCalledOnce();
  });
});
