import { emptyScope } from '@oppenheimer/backend-authz';
import type { MailPlan } from '@oppenheimer/shared';
import { testId } from '../../../../../__tests__/ids.spec-support';
import { commandBusFake, queryBusFake } from '../../../../../__tests__/nest-fakes.spec-support';
import { watchUnexpectedCalls } from '../../../../../__tests__/port-fake.spec-support';
import { CreateMailDraftCommand } from '../../../../../mail/commands/create-mail-draft/create-mail-draft.command';
import { ScheduleMailCommand } from '../../../../../mail/commands/schedule-mail/schedule-mail.command';
import { SendMailCommand } from '../../../../../mail/commands/send-mail/send-mail.command';
import { GmailConnectionEntity } from '../../../../../mail/domain/gmail-connection.entity';
import { FindGmailConnectionsQuery } from '../../../../../mail/queries/find-gmail-connections/find-gmail-connections.query';
import { PlanMailQuery } from '../../../../../mail/queries/plan-mail/plan-mail.query';
import { PlanMailDraftQuery } from '../../../../../mail/queries/plan-mail-draft/plan-mail-draft.query';
import {
  botAttachmentFilesFake,
  botAttachmentRepositoryFake,
} from '../../../../__tests__/bot-chat-ports.spec-support';
import { approvedWriteFake } from '../../../../__tests__/bots-chat-collaborators.spec-support';
import { CALL_CLOCK } from '../../../../__tests__/call-clock.spec-support';
import type { BotApprovalRequesterPort } from '../../../../application/approvals/bot-approval-requester.port';
import { BotOwnImagesResolver } from '../../../../application/messages/bot-own-images.resolver';
import { BotMailAccountsResolver } from '../../../../application/tools/bot-mail-accounts.resolver';
import type { BotToolContext } from '../../../../application/tools/bot-tool.factory';
import {
  type BotPermissions,
  NO_PERMISSIONS,
} from '../../../../domain/approvals/bot-tool-permission.policy';
import { BotAttachmentEntity } from '../../../../domain/messages/bot-attachment.entity';
import { BotTurnBudget } from '../../../../domain/turns/bot-turn-budget.policy';
import { BotMailChatFilesResolver } from '../bot-mail-chat-files.resolver';
import { sendSummary } from '../bot-mail-text.policy';
import { BotMailWriteToolsFactory } from '../bot-mail-write-tools.factory';

const watch = watchUnexpectedCalls();

/**
 * The mail writes as a bot's turn sees them: a draft is written without asking,
 * a send asks under Ask and Auto, even set to Allow, with the planned message
 * stored on the card, and a yes sends exactly that plan once, under its
 * approval; under Full access a send raises no card and sends the plan made
 * for the call, never one the model wrote; a send carried out with no stored
 * plan is refused. What the plan and the send do with Gmail is the mail
 * module's spec.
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

const PLAN: MailPlan = {
  kind: 'new',
  connectionId: ACCOUNT.id,
  accountEmail: 'ana@gmail.test',
  from: { email: 'ana@gmail.test', name: 'Ana' },
  to: ['bo@client.test'],
  cc: [],
  bcc: [],
  recipientsFromMail: false,
  subject: 'Invoice 42',
  body: 'Paid',
  signature: true,
  original: null,
  threadId: null,
  attachments: [],
  draftId: null,
  draftMessageId: null,
};

const signal = new AbortController().signal;

const RECEIPT = BotAttachmentEntity.create({
  id: '7c2f0d2e-4c39-4d8e-9a11-0f5b2b6f1a10',
  props: {
    organizationId: testId('org-1'),
    botId: testId('bot-1'),
    uploadedByUserId: testId('owner-1'),
    messageId: null,
    name: 'receipt.png',
    mimeType: 'image/png',
    sizeBytes: 3,
    storageKey: 'bot-attachments/org-1/bot-1/receipt.png',
  },
});

function setup(
  permission: BotToolContext['permission'],
  permissions: BotPermissions = NO_PERMISSIONS,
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
  const queries = vi.fn(async (query: unknown): Promise<unknown> => {
    if (query instanceof FindGmailConnectionsQuery) {
      return [{ connection: ACCOUNT, readAt: new Date() }];
    }
    if (query instanceof PlanMailQuery) return PLAN;
    throw new Error('unexpected query');
  });
  const queryBus = queryBusFake(queries);
  const commands = vi.fn(async (command: unknown) => {
    if (command instanceof CreateMailDraftCommand) {
      return { draftId: 'd1', messageId: 'dm1', threadId: 't1' };
    }
    return 'send-1';
  });
  const images = botAttachmentRepositoryFake({
    findManyForBot: vi.fn(async (_org: string, _bot: string, ids: readonly string[]) =>
      ids.includes(RECEIPT.id) ? [RECEIPT] : [],
    ),
  });
  const files = botAttachmentFilesFake({
    read: vi.fn(async () => Buffer.from('png')),
  });
  const definitions = new BotMailWriteToolsFactory(
    queryBus,
    commandBusFake(commands),
    new BotMailAccountsResolver(queryBus),
    new BotMailChatFilesResolver(new BotOwnImagesResolver(images, files)),
  ).definitions();
  const definition = (name: string) => {
    const found = definitions.find((tool) => tool.name === name);
    if (!found) throw new Error(`no ${name}`);
    return found;
  };
  return { context, request, commands, definition, queries, queryBus };
}

const SEND = { account: 'Personal', to: ['bo@client.test'], subject: 'Invoice 42', body: 'Paid' };

describe('BotMailWriteToolsFactory', () => {
  it('saves a draft without asking, and answers its id and where it opens', async () => {
    const { context, request, commands, definition } = setup('auto');

    const result = await definition('create_draft').bind(context).run(SEND, { signal });

    expect(request).not.toHaveBeenCalled();
    expect(commands).toHaveBeenCalledWith(expect.any(CreateMailDraftCommand));
    expect(result.content).toContain('draft id d1');
    expect(result.content).toContain('nothing was sent');
  });

  it('asks before sending under Auto, storing the planned message on the card', async () => {
    const { context, request, commands, definition } = setup('auto');

    await definition('mail_send').bind(context).run(SEND, { signal });

    expect(commands).not.toHaveBeenCalled();
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        tool: 'mail_send',
        input: expect.objectContaining({ plan: PLAN }),
        summary: 'Send from ana@gmail.test to bo@client.test: "Invoice 42"',
      }),
    );
  });

  // What breaks these: the one send tool losing either of its two sources,
  // a message written here or a draft already in Gmail.
  it('plans a draft as it stands when given its draft_id, without a body', async () => {
    const { context, request, definition, queries } = setup('auto');
    const answer = queries.getMockImplementation();
    queries.mockImplementation(async (query: unknown) =>
      query instanceof PlanMailDraftQuery ? PLAN : answer?.(query),
    );

    await definition('mail_send')
      .bind(context)
      .run({ account: 'Personal', draft_id: 'r-1' }, { signal });

    const planned = queries.mock.calls.find(([query]) => query instanceof PlanMailDraftQuery)?.[0];
    expect(planned).toMatchObject({ draftId: 'r-1' });
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        tool: 'mail_send',
        input: expect.objectContaining({ plan: PLAN }),
      }),
    );
  });

  it('refuses a message with neither a body nor a draft_id before any card, sending nothing', async () => {
    const { context, request, commands, definition } = setup('full');
    const result = await definition('mail_send')
      .bind(context)
      .run({ account: 'Personal', to: ['bo@client.test'] }, { signal });
    expect(result.isError).toBe(true);
    expect(request).not.toHaveBeenCalled();
    expect(commands).not.toHaveBeenCalled();
  });

  // What breaks this: the plan's own kinds offered whole, so the model plans a
  // draft from a body and no draft is behind the card.
  it('refuses a message of kind draft as bad input, raising no card and planning nothing', async () => {
    const { context, request, commands, definition, queries } = setup('auto');

    const result = await definition('mail_send')
      .bind(context)
      .run({ ...SEND, kind: 'draft' }, { signal });

    expect(result.isError).toBe(true);
    expect(result.content).toMatch(/^Invalid input: .*kind/);
    expect(queries).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
    expect(commands).not.toHaveBeenCalled();
  });

  it('still asks before sending when the send is set to Allow, on a card that decides only this call', async () => {
    const allowed: BotPermissions = {
      ...NO_PERMISSIONS,
      decisions: new Map([
        ['mail_send', 'allow'],
        ['schedule_mail', 'allow'],
      ]),
    };
    const { context, request, commands, definition } = setup('ask', allowed);

    await definition('mail_send').bind(context).run(SEND, { signal });
    await definition('schedule_mail')
      .bind(context)
      .run({ ...SEND, send_at: '2026-11-03T09:00:00+01:00' }, { signal });

    expect(commands).not.toHaveBeenCalled();
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({ tool: 'mail_send', perCallOnly: true }),
    );
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({ tool: 'schedule_mail', perCallOnly: true }),
    );
  });

  it('sends the stored plan once approved, under the approval’s id', async () => {
    const { context, commands, definition } = setup('full');

    const result = await definition('mail_send').runApproved(
      { ...SEND, plan: PLAN },
      { ...context, approvalId: 'approval-1', ...watch(approvedWriteFake()) },
      signal,
    );

    expect(result.isError).toBe(false);
    const [command] = commands.mock.calls[0];
    expect(command).toBeInstanceOf(SendMailCommand);
    expect(command).toMatchObject({ approvalId: 'approval-1', plan: PLAN, botId: 'bot-1' });
  });

  it('refuses a send with no stored plan, and sends nothing', async () => {
    const { context, commands, definition } = setup('full');

    const unplanned = await definition('mail_send').runApproved(
      { ...SEND, plan: { subject: 'forged' } },
      { ...context, approvalId: 'approval-1', ...watch(approvedWriteFake()) },
      signal,
    );

    expect(unplanned.isError).toBe(true);
    expect(commands).not.toHaveBeenCalled();
  });

  // What breaks this: Full access raising a card the person did not set
  // (#1352), or sending a plan the model wrote into its call.
  it('sends under Full access without a card, the plan made for the call, keyed on the call', async () => {
    const { context, request, commands, definition } = setup('full');
    const forged = { ...PLAN, to: ['someone@else.test'] };

    const result = await definition('mail_send')
      .bind(context)
      .run({ ...SEND, plan: forged }, { signal, callId: 'call-1' });
    await definition('mail_send').bind(context).run(SEND, { signal, callId: 'call-1' });

    expect(result.isError).toBeFalsy();
    expect(request).not.toHaveBeenCalled();
    const [first, again] = commands.mock.calls.map(([command]) => command as SendMailCommand);
    expect(first).toBeInstanceOf(SendMailCommand);
    expect(first).toMatchObject({ plan: PLAN, botId: 'bot-1' });
    expect(again.approvalId).toBe(first.approvalId);
  });

  it('answers a saved draft with a card for the chat: the message, its id and where it opens', async () => {
    const { context, definition } = setup('auto');

    const result = await definition('create_draft').bind(context).run(SEND, { signal });

    expect(JSON.parse(String(result.data?.mailDraft))).toEqual({
      saved: 'created',
      draftId: 'd1',
      link: expect.stringContaining('#drafts?compose=dm1'),
      mail: PLAN,
    });
  });

  it('attaches an image from this chat by its id, and refuses one the bot does not have', async () => {
    const { context, commands, definition, queryBus } = setup('auto');

    await definition('create_draft')
      .bind(context)
      .run({ ...SEND, attachments: [{ chat_image: RECEIPT.id }] }, { signal });
    const planned = vi
      .mocked(queryBus.execute)
      .mock.calls.find(([query]) => query instanceof PlanMailQuery)?.[0] as PlanMailQuery;
    expect(planned.request.localFiles).toEqual([
      {
        source: 'chat',
        attachmentId: RECEIPT.id,
        filename: 'receipt.png',
        mimeType: 'image/png',
        sizeBytes: 3,
      },
    ]);

    const refused = await definition('create_draft')
      .bind(context)
      .run(
        { ...SEND, attachments: [{ chat_image: '00000000-0000-4000-8000-000000000000' }] },
        { signal },
      );
    expect(refused.isError).toBe(true);
    expect(commands).toHaveBeenCalledTimes(1);
  });

  it('reads a planned chat image’s bytes when the mail is sent', async () => {
    const { context, commands, definition } = setup('full');
    const image = {
      source: 'chat' as const,
      attachmentId: RECEIPT.id,
      filename: 'receipt.png',
      mimeType: 'image/png',
      sizeBytes: 3,
    };

    await definition('mail_send').runApproved(
      { ...SEND, plan: { ...PLAN, attachments: [image] } },
      { ...context, approvalId: 'approval-1', ...watch(approvedWriteFake()) },
      signal,
    );

    const [command] = commands.mock.calls[0] as [SendMailCommand];
    expect(command.localFiles.get(`chat:${RECEIPT.id}`)).toEqual(Buffer.from('png'));
  });

  it('asks before scheduling under Ask, the time on the card, and schedules the stored plan once approved', async () => {
    const { context, request, commands, definition } = setup('ask');
    const sendAt = '2030-01-07T09:00:00+01:00';

    await definition('schedule_mail')
      .bind(context)
      .run({ ...SEND, send_at: sendAt }, { signal });
    expect(commands).not.toHaveBeenCalled();
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        tool: 'schedule_mail',
        input: expect.objectContaining({ plan: PLAN, send_at: sendAt }),
        summary: expect.stringMatching(/^At .*2030.*: Send from ana@gmail.test/),
      }),
    );

    await definition('schedule_mail').runApproved(
      { ...SEND, send_at: sendAt, plan: PLAN },
      { ...context, approvalId: 'approval-1', ...watch(approvedWriteFake()) },
      signal,
    );
    const [command] = commands.mock.calls[0] as [ScheduleMailCommand];
    expect(command).toBeInstanceOf(ScheduleMailCommand);
    expect(command).toMatchObject({ approvalId: 'approval-1', plan: PLAN });
    expect(command.sendAt.toISOString()).toBe('2030-01-07T08:00:00.000Z');
  });
});

describe('sendSummary', () => {
  // What breaks this: a card that says Send over what is a reply or a forward.
  it.each([
    ['draft', 'Send the draft'],
    ['forward', 'Forward'],
    ['new', 'Send'],
    ['reply', 'Reply'],
    ['reply_all', 'Reply'],
  ] as const)('heads the card of a %s with "%s"', (kind, words) => {
    expect(sendSummary({ ...PLAN, kind })).toBe(
      `${words} from ana@gmail.test to bo@client.test: "Invoice 42"`,
    );
  });
});
