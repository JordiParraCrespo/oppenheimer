import { emptyScope } from '@oppenheimer/backend-authz';
import { Duration, FakeClock, Time } from '@oppenheimer/backend-core';
import { None, Some } from 'oxide.ts';
import { testId } from '../../__tests__/ids.spec-support';
import { commandBusFake, queryBusFake } from '../../__tests__/nest-fakes.spec-support';
import { ConnectGmailHttpController } from '../commands/connect-gmail/connect-gmail.http.controller';
import { UpdateGmailConnectionHttpController } from '../commands/update-gmail-connection/update-gmail-connection.http.controller';
import { GmailConnectionEntity } from '../domain/gmail-connection.entity';
import { GmailConnectionResponseMapper } from '../dtos/gmail-connection-response.mapper';
import { FindGmailConnectionQuery } from '../queries/find-gmail-connection/find-gmail-connection.query';
import { FindGmailConnectionQueryHandler } from '../queries/find-gmail-connection/find-gmail-connection.query-handler';
import { FindGmailConnectionsHttpController } from '../queries/find-gmail-connections/find-gmail-connections.http.controller';
import { FindGmailConnectionsQuery } from '../queries/find-gmail-connections/find-gmail-connections.query';
import { FindGmailConnectionsQueryHandler } from '../queries/find-gmail-connections/find-gmail-connections.query-handler';
import { gmailConnectionRepositoryFake } from './mail-ports.spec-support';

/**
 * An account's answer is dated by the clock of the query that read it. What
 * breaks it: a lost mailbox history said for ever, or no longer said the
 * morning after.
 */
const RESET_AT = Time.fromDate(new Date('2026-12-01T18:00:00Z'));
const scope = emptyScope(testId('owner-1'), testId('org-1'));

function resetAccount(): GmailConnectionEntity {
  const { id, createdAt, updatedAt, ...connected } = GmailConnectionEntity.connect({
    organizationId: testId('org-1'),
    userId: testId('owner-1'),
    googleSubject: 'sub-1',
    accountEmail: 'ana@gmail.test',
    label: 'Personal',
    refreshTokenSealed: Buffer.from('sealed'),
    scopes: [],
  }).getProps();
  const at = RESET_AT.toDate();
  const watchCheck = { checkedAt: at, failedAt: null, failure: null, historyResetAt: at };
  return GmailConnectionEntity.create({
    id,
    createdAt,
    updatedAt,
    props: { ...connected, watchCheck },
  });
}

describe('a Gmail account’s answer', () => {
  it.each([
    ['still says its history was reset the next morning', Duration.hours(15), 'history_reset'],
    ['no longer says so a day on', Duration.days(1), 'ok'],
  ])('%s, alone or in the list', async (_, wait, state) => {
    const account = resetAccount();
    const connections = gmailConnectionRepositoryFake({
      findAllOwn: async () => [account],
      findOwnById: async () => Some(account),
    });
    const clock = new FakeClock(RESET_AT.add(wait));
    const mapper = new GmailConnectionResponseMapper();
    const wrote = commandBusFake(async () => account.id);
    const one = new FindGmailConnectionQueryHandler(connections, clock);
    const all = new FindGmailConnectionsQueryHandler(connections, clock);
    const read = queryBusFake((query: FindGmailConnectionQuery | FindGmailConnectionsQuery) =>
      query instanceof FindGmailConnectionQuery ? one.execute(query) : all.execute(query),
    );

    const answers = [
      await new ConnectGmailHttpController(wrote, read, mapper).connect(scope, {
        code: 'c',
        state: 's',
      }),
      await new UpdateGmailConnectionHttpController(wrote, read, mapper).update(scope, account.id, {
        label: 'Personal',
      }),
      ...(await new FindGmailConnectionsHttpController(read, mapper).find(scope)),
    ];

    const expected = { id: account.id, watch: { state } };
    expect(answers).toMatchObject([expected, expected, expected]);
    expect(connections.findOwnById).toHaveBeenCalledWith(scope, account.id);
    expect(connections.findAllOwn).toHaveBeenCalledWith(scope);
  });

  it('is MAIL_001 for an account that is not the caller’s', async () => {
    const connections = gmailConnectionRepositoryFake({ findOwnById: async () => None });
    await expect(
      new FindGmailConnectionQueryHandler(connections, new FakeClock(RESET_AT)).execute(
        new FindGmailConnectionQuery({ scope, id: 'someone-elses' }),
      ),
    ).rejects.toMatchObject({ code: 'MAIL_001' });
  });
});

it('answers a started connection with where to consent, and until when', () => {
  const expiresAt = RESET_AT.toDate();
  expect(
    new GmailConnectionResponseMapper().toStartResponse({
      url: 'https://google.test/o',
      expiresAt,
    }),
  ).toEqual({ url: 'https://google.test/o', expiresAt: '2026-12-01T18:00:00.000Z' });
});
