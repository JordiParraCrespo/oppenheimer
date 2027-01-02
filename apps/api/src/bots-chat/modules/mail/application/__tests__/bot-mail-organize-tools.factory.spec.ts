import { emptyScope } from '@oppenheimer/backend-authz';
import { Duration } from '@oppenheimer/backend-core';
import { testId } from '../../../../../__tests__/ids.spec-support';
import { commandBusFake, queryBusFake } from '../../../../../__tests__/nest-fakes.spec-support';
import { OrganizeMailCommand } from '../../../../../mail/commands/organize-mail/organize-mail.command';
import { TrashMailCommand } from '../../../../../mail/commands/trash-mail/trash-mail.command';
import { GmailConnectionEntity } from '../../../../../mail/domain/gmail-connection.entity';
import type {
  GmailBulkOutcome,
  GmailLabel,
} from '../../../../../mail/infrastructure/gmail-provider.port';
import { FindGmailConnectionsQuery } from '../../../../../mail/queries/find-gmail-connections/find-gmail-connections.query';
import { FindMailLabelsQuery } from '../../../../../mail/queries/find-mail-labels/find-mail-labels.query';
import { CALL_CLOCK } from '../../../../__tests__/call-clock.spec-support';
import type { BotApprovalRequesterPort } from '../../../../application/approvals/bot-approval-requester.port';
import { BotMailAccountsResolver } from '../../../../application/tools/bot-mail-accounts.resolver';
import type { BotToolContext } from '../../../../application/tools/bot-tool.factory';
import {
  type BotPermissions,
  NO_PERMISSIONS,
} from '../../../../domain/approvals/bot-tool-permission.policy';
import { BotTurnBudget } from '../../../../domain/turns/bot-turn-budget.policy';
import { BotMailOrganizeToolsFactory } from '../bot-mail-organize-tools.factory';

/**
 * Organizing as a bot's turn sees it: marking under Approve everything runs
 * without a card, trashing asks under every preset until the owner allows it
 * and then runs on its own, untrashing never asks, a label card stores the
 * labels' ids with their names on its line, more than 100 at once is refused
 * before Gmail is asked, and a thread Gmail does not have is named in the
 * answer. Gmail's own calls are the gateway's spec.
 */
const ACCOUNT = GmailConnectionEntity.connect({
  organizationId: testId('org-1'),
  userId: testId('owner-1'),
  googleSubject: 'sub-1',
  accountEmail: 'ana@gmail.test',
  label: 'Personal',
  refreshTokenSealed: Buffer.from('sealed'),
  scopes: [],
});

const LABELS: GmailLabel[] = [
  {
    id: 'INBOX',
    name: 'INBOX',
    type: 'system',
    messagesTotal: null,
    messagesUnread: null,
    threadsUnread: null,
  },
  {
    id: 'Label_7',
    name: 'Invoices',
    type: 'user',
    messagesTotal: 3,
    messagesUnread: 0,
    threadsUnread: 0,
  },
];

const signal = new AbortController().signal;

function setup(
  permission: BotToolContext['permission'],
  permissions: BotPermissions = NO_PERMISSIONS,
  outcome: Partial<GmailBulkOutcome> = {},
) {
  const request = vi.fn<BotApprovalRequesterPort['request']>(async () => ({
    status: 'requested',
    approvalId: 'approval-1',
  }));
  const context: BotToolContext = {
    owner: emptyScope(testId('owner-1'), testId('org-1')),
    organizationId: testId('org-1'),
    botId: testId('bot-1'),
    conversationId: 'bot-1',
    turnId: 'turn-1',
    homeHostId: null,
    timeZone: 'UTC',
    permission,
    permissions,
    budget: new BotTurnBudget(),
    clock: CALL_CLOCK,
    credentialScopes: null,
    approvals: { request },
  };
  const queryBus = queryBusFake(
    vi.fn(async (query: unknown) => {
      if (query instanceof FindGmailConnectionsQuery) {
        return [{ connection: ACCOUNT, readAt: new Date() }];
      }
      if (query instanceof FindMailLabelsQuery) return LABELS;
      throw new Error('unexpected query');
    }),
  );
  const commands = vi.fn(async (command: unknown) =>
    command instanceof TrashMailCommand || command instanceof OrganizeMailCommand
      ? { changed: ['t1'], missing: ['gone'], notReached: [], limited: null, ...outcome }
      : null,
  );
  const tools = new BotMailOrganizeToolsFactory(
    queryBus,
    commandBusFake(commands),
    new BotMailAccountsResolver(queryBus),
  ).definitions();
  const tool = (name: string) => {
    const found = tools.find((definition) => definition.name === name);
    if (!found) throw new Error(`no ${name}`);
    return found.bind(context);
  };
  return { request, commands, tool };
}

describe('BotMailOrganizeToolsFactory', () => {
  it('marks under Approve everything without a card, and says which thread Gmail did not have', async () => {
    const { request, commands, tool } = setup('full');

    const result = await tool('mark_mail').run(
      { account: 'Personal', thread_ids: ['t1', 'gone'], read: true, starred: true },
      { signal },
    );

    expect(request).not.toHaveBeenCalled();
    expect(commands).toHaveBeenCalledWith(
      expect.objectContaining({
        threadIds: ['t1', 'gone'],
        change: { add: ['STARRED'], remove: ['UNREAD'] },
      }),
    );
    expect(result.content).toContain('1 changed');
    expect(result.content).toContain('gone');
  });

  it.each([
    [{ read: true, starred: true }, 'read and starred'],
    [{ read: false, starred: false, important: false }, 'unread and not starred and not important'],
    [{ important: true }, 'important'],
  ])('says on the card only the marks a call sets: %j', async (marks, words) => {
    const { request, tool } = setup('ask');
    await tool('mark_mail').run({ account: 'Personal', thread_ids: ['t1'], ...marks }, { signal });
    expect(request.mock.calls[0]?.[0].summary).toMatch(new RegExp(`^Mark 1 thread ${words} in `));
  });

  it('asks before trashing under Auto, on a card a yes can make standing, and never before bringing threads back', async () => {
    const { request, commands, tool } = setup('auto');

    await tool('trash_mail').run({ account: 'Personal', thread_ids: ['t1'] }, { signal });
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        tool: 'trash_mail',
        summary: expect.stringContaining('Move 1 thread to Trash'),
        perCallOnly: false,
      }),
    );
    expect(commands).not.toHaveBeenCalled();

    await tool('untrash_mail').run({ account: 'Personal', thread_ids: ['t1'] }, { signal });
    expect(commands).toHaveBeenCalledWith(expect.objectContaining({ trash: false }));
  });

  // What breaks this: a wait counted from another clock than the call's, so the bot tries too soon.
  it('says how long Gmail asked it to wait when it stopped partway, and what it did not reach', async () => {
    const { tool } = setup('full', NO_PERMISSIONS, {
      missing: [],
      notReached: ['t2'],
      limited: { system: 'Gmail', resetAt: CALL_CLOCK.now().add(Duration.minutes(2)).toDate() },
    });

    const result = await tool('untrash_mail').run(
      { account: 'Personal', thread_ids: ['t1', 't2'] },
      { signal },
    );

    expect(result.content).toContain('Brought back from Trash');
    expect(result.content).toContain('in about 2 min');
    expect(result.content).toContain('Not reached: t2.');
  });

  it('trashes without a card under Full access, which skips every card', async () => {
    const { request, commands, tool } = setup('full');

    await tool('trash_mail').run({ account: 'Personal', thread_ids: ['t1'] }, { signal });

    expect(request).not.toHaveBeenCalled();
    expect(commands).toHaveBeenCalledWith(
      expect.objectContaining({ threadIds: ['t1'], trash: true }),
    );
  });

  it('trashes without a card once the owner has allowed it', async () => {
    const allowed: BotPermissions = {
      ...NO_PERMISSIONS,
      decisions: new Map([['trash_mail', 'allow']]),
    };
    const { request, commands, tool } = setup('full', allowed);

    const result = await tool('trash_mail').run(
      { account: 'Personal', thread_ids: ['t1'] },
      { signal },
    );

    expect(request).not.toHaveBeenCalled();
    expect(commands).toHaveBeenCalledWith(
      expect.objectContaining({ threadIds: ['t1'], trash: true }),
    );
    expect(result.content).toContain('Moved to Trash');
  });

  it('stores a label card with the labels’ ids, and names them on its line', async () => {
    const { request, tool } = setup('auto');

    await tool('label_mail').run(
      { account: 'Personal', thread_ids: ['t1'], add: ['invoices'], remove: ['INBOX'] },
      { signal },
    );

    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        input: expect.objectContaining({ add: ['Label_7'], remove: ['INBOX'] }),
        summary: expect.stringContaining('put "Invoices" on and take "INBOX" off 1 thread'),
      }),
    );
  });

  it('refuses a label the account lacks before raising a card, and more than 100 threads before asking Gmail', async () => {
    const { request, commands, tool } = setup('auto');

    const unknown = await tool('label_mail').run(
      { account: 'Personal', thread_ids: ['t1'], add: ['Receipts'] },
      { signal },
    );
    const tooMany = await tool('untrash_mail').run(
      { account: 'Personal', thread_ids: Array.from({ length: 101 }, (_, i) => `t${i}`) },
      { signal },
    );

    expect(unknown.content).toContain('No label "Receipts"');
    expect(tooMany.isError).toBe(true);
    expect(request).not.toHaveBeenCalled();
    expect(commands).not.toHaveBeenCalled();
  });

  it('refuses putting Trash on mail, so trashing always goes through trash_mail’s card', async () => {
    const { request, commands, tool } = setup('full');

    const result = await tool('label_mail').run(
      { account: 'Personal', thread_ids: ['t1'], add: ['TRASH'] },
      { signal },
    );

    expect(result.content).toContain('Use trash_mail');
    expect(request).not.toHaveBeenCalled();
    expect(commands).not.toHaveBeenCalled();
  });

  it('refuses a call over the limit before a card is raised, and stores the account by its id', async () => {
    const { request, tool } = setup('auto');
    const many = (prefix: string) => Array.from({ length: 60 }, (_, i) => `${prefix}${i}`);

    const tooMany = await tool('mark_mail').run(
      { account: 'Personal', thread_ids: many('t'), message_ids: many('m'), read: true },
      { signal },
    );
    expect(tooMany.isError).toBe(true);
    expect(request).not.toHaveBeenCalled();

    await tool('archive_mail').run({ account: 'Personal', thread_ids: ['t1'] }, { signal });
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({ input: expect.objectContaining({ account: ACCOUNT.id }) }),
    );
  });
});
