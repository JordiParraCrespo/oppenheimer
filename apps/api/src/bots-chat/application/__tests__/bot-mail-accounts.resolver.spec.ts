import { emptyScope } from '@oppenheimer/backend-authz';
import { testId } from '../../../__tests__/ids.spec-support';
import { queryBusFake } from '../../../__tests__/nest-fakes.spec-support';
import { GmailConnectionEntity } from '../../../mail/domain/gmail-connection.entity';
import { FindGmailConnectionsQuery } from '../../../mail/queries/find-gmail-connections/find-gmail-connections.query';
import { BotMailAccountsResolver } from '../tools/bot-mail-accounts.resolver';

/**
 * Whose Gmail accounts a mail tool is given. How a name, an address or an id
 * picks one is `bot-mail-tools.factory.spec.ts`'s.
 */
const owner = emptyScope(testId('owner-1'), testId('org-1'));
const PERSONAL = GmailConnectionEntity.connect({
  organizationId: testId('org-1'),
  userId: testId('owner-1'),
  googleSubject: 'sub-1',
  accountEmail: 'ana@gmail.test',
  label: 'Personal',
  refreshTokenSealed: Buffer.from('sealed'),
  scopes: [],
});

describe('BotMailAccountsResolver', () => {
  // What breaks this: a mail tool that reads the accounts of anyone but the
  // person the turn acts for.
  it.each<[string, (accounts: BotMailAccountsResolver) => Promise<unknown>]>([
    ['all of them', (accounts) => accounts.all(owner)],
    ['the ones to use when none is named', (accounts) => accounts.choose(owner, undefined)],
    ['the one named', (accounts) => accounts.one(owner, 'Personal')],
  ])('asks for %s in the owner’s scope', async (_, read) => {
    const execute = vi.fn(async (_query: unknown) => [
      { connection: PERSONAL, readAt: new Date('2026-10-28T09:00:00Z') },
    ]);
    await read(new BotMailAccountsResolver(queryBusFake(execute)));
    expect(execute.mock.calls).toEqual([[new FindGmailConnectionsQuery({ scope: owner })]]);
  });
});
