import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import type { AggregateID } from '@oppenheimer/backend-ddd';
import {
  type BotMailDraft,
  MAIL_ATTACHMENTS_MAX,
  MAIL_MESSAGE_ID_MAX,
  MAIL_PART_ID_MAX,
  MAIL_PLAN_KINDS,
  MAIL_RECIPIENTS_MAX,
  MAIL_SCHEDULE_MAX_DAYS,
  MAIL_SENDS_PER_DAY,
  type MailPlan,
  mailPlanSchema,
  rfc3339InstantSchema,
} from '@oppenheimer/shared';
import { z } from 'zod';
import { CancelScheduledMailCommand } from '../../../../mail/commands/cancel-scheduled-mail/cancel-scheduled-mail.command';
import { CreateMailDraftCommand } from '../../../../mail/commands/create-mail-draft/create-mail-draft.command';
import { DeleteMailDraftCommand } from '../../../../mail/commands/delete-mail-draft/delete-mail-draft.command';
import { ScheduleMailCommand } from '../../../../mail/commands/schedule-mail/schedule-mail.command';
import { SendMailCommand } from '../../../../mail/commands/send-mail/send-mail.command';
import { UpdateMailDraftCommand } from '../../../../mail/commands/update-mail-draft/update-mail-draft.command';
import { gmailMessageLink } from '../../../../mail/domain/gmail-link.policy';
import type { MailSendEntity } from '../../../../mail/domain/mail-send.entity';
import type { MailRequest } from '../../../../mail/domain/mail-send.policy';
import type { GmailDraftRef } from '../../../../mail/infrastructure/gmail-provider.port';
import { FindSentMailQuery } from '../../../../mail/queries/find-sent-mail/find-sent-mail.query';
import { PlanMailQuery } from '../../../../mail/queries/plan-mail/plan-mail.query';
import { PlanMailDraftQuery } from '../../../../mail/queries/plan-mail-draft/plan-mail-draft.query';
import type { BotMailAccountsPort } from '../../../application/tools/bot-mail-accounts.port';
import {
  type BotToolAnswer,
  type BotToolArea,
  type BotToolCallContext,
  type BotToolDefinition,
  BotToolRefusal,
  defineBotTool,
  toolLimit,
} from '../../../application/tools/bot-tool.factory';
import { BOT_MAIL_ACCOUNTS } from '../../../bots-chat.di-tokens';
import { uuidV5 } from '../../../domain/follow-ups/bot-routine.policy';
import { describeAccount } from '../../../domain/tools/bot-mail-account.policy';
import { promptText } from '../../../domain/tools/bot-prompt-text.policy';
import { formatToolList, formatToolTime } from '../../../domain/tools/bot-tool-text.policy';
import { BotMailChatFilesResolver } from './bot-mail-chat-files.resolver';
import {
  describePlan,
  describeSend,
  draftCardOf,
  gmailDraftLink,
  sendSummary,
} from './bot-mail-text.policy';

/** Sends one list_sent_mail call shows at most, and when it names no limit. */
const SENT_MAIL_LIMIT_MAX = 50;
const SENT_MAIL_LIMIT_DEFAULT = 20;

const account = z.string().trim().min(1).max(320).describe(promptText('mail/tools-write.account'));
const recipients = z
  .array(z.string().trim().min(3).max(320))
  .max(MAIL_RECIPIENTS_MAX)
  .default([])
  .describe(promptText('mail/tools-write.recipients'));

/** What a message is, as create_draft, update_draft and mail_send take it. */
const message = z.object({
  account,
  kind: z
    .enum(MAIL_PLAN_KINDS)
    // A draft that is there already is sent by its own id.
    .exclude(['draft'])
    .default('new')
    .describe(promptText('mail/tools-write.message-kind')),
  message_id: z
    .string()
    .trim()
    .min(1)
    .max(MAIL_MESSAGE_ID_MAX)
    .optional()
    .describe(promptText('mail/tools-write.message-message-id')),
  to: recipients,
  cc: recipients,
  bcc: recipients,
  subject: z
    .string()
    .trim()
    .max(500)
    .optional()
    .describe(promptText('mail/tools-write.message-subject')),
  body: z.string().max(50_000).describe(promptText('mail/tools-write.message-body')),
  from: z.string().trim().max(320).optional().describe(promptText('mail/tools-write.message-from')),
  signature: z.boolean().default(true).describe(promptText('mail/tools-write.message-signature')),
  attachments: z
    .array(
      z.union([
        z.object({
          message_id: z.string().min(1).max(MAIL_MESSAGE_ID_MAX),
          part_id: z.string().min(1).max(MAIL_PART_ID_MAX),
        }),
        z.object({ chat_image: z.string().uuid() }),
      ]),
    )
    .max(MAIL_ATTACHMENTS_MAX)
    .default([])
    .describe(promptText('mail/tools-write.message-attachments')),
});

type MessageInput = z.output<typeof message>;

/** Filled by Oppenheimer when the card is raised: the message exactly as it will go. */
const plan = z
  .record(z.string(), z.unknown())
  .optional()
  .describe(promptText('mail/tools-write.plan-leave-out-oppenheimer'));

/**
 * Mail, the writes: drafts written freely into the owner's Gmail, since a draft
 * never sends; a draft deleted after asking; and sending, which asks every
 * time, whatever the bot's preset. A send card stores the planned message
 * (alias, recipients, subject, body, threading, files) and a yes sends exactly
 * that, once.
 */
@Injectable()
export class BotMailWriteToolsFactory implements BotToolArea {
  readonly group = 'mail' as const;

  constructor(
    private readonly queryBus: QueryBus,
    private readonly commandBus: CommandBus,
    @Inject(BOT_MAIL_ACCOUNTS) private readonly accounts: BotMailAccountsPort,
    private readonly chatFiles: BotMailChatFilesResolver,
  ) {}

  definitions(): readonly BotToolDefinition[] {
    return [
      this.createDraft(),
      this.updateDraft(),
      this.deleteDraft(),
      this.sendMail(),
      this.scheduleMail(),
      this.cancelScheduled(),
      this.listSent(),
    ];
  }

  private createDraft(): BotToolDefinition {
    return defineBotTool({
      name: 'create_draft',
      scope: 'mail:write',
      description: promptText('mail/tools-write.create-draft', {
        mailRecipientsMax: String(MAIL_RECIPIENTS_MAX),
      }),
      input: message,
      run: async (input, context) => {
        const planned = await this.plan(input, context);
        const draft = await this.commandBus.execute<CreateMailDraftCommand, GmailDraftRef>(
          new CreateMailDraftCommand({
            scope: context.owner,
            plan: planned,
            localFiles: await this.chatFiles.bytes(planned, context),
          }),
        );
        return draftAnswer('created', planned, draft);
      },
    });
  }

  private updateDraft(): BotToolDefinition {
    return defineBotTool({
      name: 'update_draft',
      scope: 'mail:write',
      description: promptText('mail/tools-write.update-draft', {
        mailRecipientsMax: String(MAIL_RECIPIENTS_MAX),
      }),
      input: message.extend({
        draft_id: z
          .string()
          .trim()
          .min(1)
          .max(100)
          .describe(promptText('mail/tools-write.update-draft-draft-id')),
      }),
      run: async (input, context) => {
        const planned = await this.plan(input, context);
        const draft = await this.commandBus.execute<UpdateMailDraftCommand, GmailDraftRef>(
          new UpdateMailDraftCommand({
            scope: context.owner,
            draftId: input.draft_id,
            plan: planned,
            localFiles: await this.chatFiles.bytes(planned, context),
          }),
        );
        return draftAnswer('updated', planned, draft);
      },
    });
  }

  private deleteDraft(): BotToolDefinition {
    return defineBotTool({
      name: 'delete_draft',
      asks: true,
      scope: 'mail:write',
      description: promptText('mail/tools-write.delete-draft'),
      input: z.object({
        account,
        draft_id: z
          .string()
          .trim()
          .min(1)
          .max(100)
          .describe(promptText('mail/tools-write.update-draft-draft-id')),
      }),
      // The card stores the account's id: a rename while it waits does not change what a yes deletes.
      normalize: async (input, context) => ({
        ...input,
        account: (await this.accounts.one(context.owner, input.account)).id,
      }),
      summarize: async (input, context) => {
        const planned = await this.draftPlan(input, context);
        return `Delete the draft "${planned.subject}" to ${planned.to.join(', ') || 'nobody'} from ${planned.accountEmail}`;
      },
      run: async (input, context) => {
        const connection = await this.accounts.one(context.owner, input.account);
        await this.commandBus.execute(
          new DeleteMailDraftCommand({
            scope: context.owner,
            connectionId: connection.id,
            draftId: input.draft_id,
          }),
        );
        return `Draft ${input.draft_id} deleted from ${describeAccount(connection)}.`;
      },
    });
  }

  /**
   * One send for a message written in the call or a draft already in Gmail:
   * `draft_id` sends that draft as it stands, else the message fields are the
   * message. Either way the card stores the plan, and a yes sends that.
   */
  private sendMail(): BotToolDefinition {
    return this.sending({
      name: 'mail_send',
      description: promptText('mail/tools-write.mail-send', {
        mailRecipientsMax: String(MAIL_RECIPIENTS_MAX),
        mailSendsPerDay: String(MAIL_SENDS_PER_DAY),
      }),
      input: message.partial({ body: true }).extend({
        draft_id: z
          .string()
          .trim()
          .min(1)
          .max(100)
          .optional()
          .describe(promptText('mail/tools-write.mail-send-draft-id')),
        plan,
      }),
      planOf: (input, context) => {
        if (input.draft_id) {
          return this.draftPlan({ account: input.account, draft_id: input.draft_id }, context);
        }
        if (input.body === undefined) {
          throw new BotToolRefusal(promptText('mail/tools-write.mail-send-needs-body'));
        }
        return this.plan({ ...input, body: input.body }, context);
      },
    });
  }

  private scheduleMail(): BotToolDefinition {
    return defineBotTool({
      name: 'schedule_mail',
      asks: 'pinned',
      perCallOnly: true,
      scope: 'mail:write',
      description: promptText('mail/tools-write.schedule-mail', {
        mailScheduleMaxDays: String(MAIL_SCHEDULE_MAX_DAYS),
        mailRecipientsMax: String(MAIL_RECIPIENTS_MAX),
      }),
      input: message.partial({ body: true }).extend({
        send_at: rfc3339InstantSchema.describe(
          promptText('mail/tools-write.schedule-mail-send-at'),
        ),
        draft_id: z
          .string()
          .trim()
          .min(1)
          .max(100)
          .optional()
          .describe(promptText('mail/tools-write.schedule-mail-draft-id')),
        plan,
      }),
      normalize: async (input, context) => ({
        ...input,
        plan: input.draft_id
          ? await this.draftPlan({ account: input.account, draft_id: input.draft_id }, context)
          : await this.plan({ ...input, body: input.body ?? '' }, context),
      }),
      summarize: (input, context) =>
        `At ${formatToolTime(new Date(input.send_at), context.timeZone)}: ${sendSummary(storedPlan(input.plan))}`,
      run: async (input, context) => {
        const approvalId = sendKeyOf(context);
        const planned = storedPlan(input.plan);
        const id = await this.commandBus.execute<ScheduleMailCommand, AggregateID>(
          new ScheduleMailCommand({
            scope: context.owner,
            plan: planned,
            sendAt: new Date(input.send_at),
            approvalId,
            botId: context.botId,
          }),
        );
        return promptText('mail/tools-write.schedule-mail-scheduled-id-from', {
          id,
          email: planned.from.email,
          formatToolTime: formatToolTime(new Date(input.send_at), context.timeZone),
          subject: planned.subject,
        });
      },
    });
  }

  private cancelScheduled(): BotToolDefinition {
    return defineBotTool({
      name: 'cancel_scheduled_mail',
      scope: 'mail:write',
      description: promptText('mail/tools-write.cancel-scheduled-mail'),
      input: z.object({
        id: z.string().uuid().describe(promptText('mail/tools-write.cancel-scheduled-mail-id')),
      }),
      run: async (input, context) => {
        await this.commandBus.execute(
          new CancelScheduledMailCommand({ scope: context.owner, sendId: input.id }),
        );
        return promptText('mail/tools-write.cancel-scheduled-mail-done', {
          id: input.id,
        });
      },
    });
  }

  /**
   * A tool that sends: it asks under Ask and Auto, the card stores the plan
   * `planOf` makes, and a yes sends that plan and nothing else, once. Under
   * Full access it raises no card and sends the plan `planOf` made for the
   * call, never one the model wrote. The send tools differ only in where the
   * plan comes from.
   */
  private sending<Input extends z.ZodType<{ plan?: Record<string, unknown> }>>(tool: {
    name: string;
    description: string;
    input: Input;
    planOf: (input: z.output<Input>, context: BotToolCallContext) => Promise<MailPlan>;
  }): BotToolDefinition {
    return defineBotTool({
      name: tool.name,
      asks: 'pinned',
      perCallOnly: true,
      scope: 'mail:write',
      description: tool.description,
      input: tool.input,
      normalize: async (input, context) => ({ ...input, plan: await tool.planOf(input, context) }),
      summarize: (input) => sendSummary(storedPlan(input.plan)),
      run: async (input, context) => this.send(storedPlan(input.plan), context),
    });
  }

  private listSent(): BotToolDefinition {
    return defineBotTool({
      name: 'list_sent_mail',
      readOnly: true,
      scope: 'mail:read',
      description: promptText('mail/tools-write.list-sent-mail', {
        sentMailLimitMax: String(SENT_MAIL_LIMIT_MAX),
      }),
      input: z.object({
        limit: toolLimit(SENT_MAIL_LIMIT_MAX, SENT_MAIL_LIMIT_DEFAULT, (bounds) =>
          promptText('mail/tools.limit', bounds),
        ),
      }),
      run: async (input, context) => {
        const sends = await this.queryBus.execute<FindSentMailQuery, MailSendEntity[]>(
          new FindSentMailQuery({ scope: context.owner, limit: input.limit }),
        );
        return formatToolList(
          'Sent by bots',
          sends.map((send) => describeSend(send, context.timeZone)),
          promptText('mail/tools-write.list-sent-mail-bot-has-sent'),
        );
      },
    });
  }

  private async send(
    planned: MailPlan,
    context: BotToolCallContext & { approvalId?: string; callId?: string },
  ) {
    const approvalId = sendKeyOf(context);
    await this.commandBus.execute<SendMailCommand, AggregateID>(
      new SendMailCommand({
        scope: context.owner,
        plan: planned,
        approvalId,
        botId: context.botId,
        localFiles: await this.chatFiles.bytes(planned, context),
      }),
    );
    return promptText('mail/tools-write.send', {
      email: planned.from.email,
      value: [...planned.to, ...planned.cc, ...planned.bcc].join(', '),
      subject: planned.subject,
    });
  }

  private async plan(input: MessageInput, context: BotToolCallContext): Promise<MailPlan> {
    if (input.kind !== 'new' && !input.message_id) {
      throw new BotToolRefusal(
        promptText('mail/tools-write.plan-names-message-answers', { kind: input.kind }),
      );
    }
    const connection = await this.accounts.one(context.owner, input.account);
    return this.queryBus.execute<PlanMailQuery, MailPlan>(
      new PlanMailQuery({
        scope: context.owner,
        connectionId: connection.id,
        request: {
          ...requestOf(input),
          localFiles: await this.chatFiles.planned(chatImagesOf(input.attachments), context),
        },
      }),
    );
  }

  private async draftPlan(
    input: { account: string; draft_id: string },
    context: BotToolCallContext,
  ): Promise<MailPlan> {
    const connection = await this.accounts.one(context.owner, input.account);
    return this.queryBus.execute<PlanMailDraftQuery, MailPlan>(
      new PlanMailDraftQuery({
        scope: context.owner,
        connectionId: connection.id,
        draftId: input.draft_id,
      }),
    );
  }
}

/** The chat images among a call's files, by id. */
function chatImagesOf(attachments: MessageInput['attachments']): string[] {
  return attachments.flatMap((file) => ('chat_image' in file ? [file.chat_image] : []));
}

function requestOf(input: MessageInput): Omit<MailRequest, 'localFiles'> {
  return {
    kind: input.kind,
    messageId: input.message_id ?? null,
    to: input.to,
    cc: input.cc,
    bcc: input.bcc,
    subject: input.subject ?? null,
    body: input.body,
    from: input.from ?? null,
    signature: input.signature,
    attachments: input.attachments.flatMap((file) =>
      'message_id' in file ? [{ messageId: file.message_id, partId: file.part_id }] : [],
    ),
  };
}

/**
 * The key a send is claimed under, so a retry sends it once: the approval
 * that carries it out, or, under Full access where no card is raised, the
 * call in its turn.
 */
function sendKeyOf(context: { approvalId?: string; turnId: string; callId?: string }): string {
  if (context.approvalId) return context.approvalId;
  return uuidV5(`${context.turnId}:${context.callId ?? randomUUID()}`, MAIL_SEND_KEY_NAMESPACE);
}

/** The RFC 4122 namespace of the keys of sends no card carried out. */
const MAIL_SEND_KEY_NAMESPACE = '2b7e4f1a-8c3d-4e9b-a6f2-5d1c0e8b7a43';

/** The plan the card stored; a call carried out without one is refused, never planned anew. */
function storedPlan(stored: unknown): MailPlan {
  const parsed = mailPlanSchema.safeParse(stored);
  if (!parsed.success) {
    throw new BotToolRefusal(promptText('mail/tools-write.stored-plan'));
  }
  return parsed.data;
}

function draftAnswer(
  saved: BotMailDraft['saved'],
  planned: MailPlan,
  draft: GmailDraftRef,
): BotToolAnswer {
  const said = saved === 'created' ? 'Draft saved' : 'Draft updated';
  return {
    content: [
      promptText('mail/tools-write.draft-answer-content', {
        said,
        accountEmail: planned.accountEmail,
        draftId: draft.draftId,
      }),
      describePlan(planned),
      `Open it in Gmail: ${gmailDraftLink(planned.accountEmail, draft.messageId)}`,
      `Its thread: ${gmailMessageLink(planned.accountEmail, draft.threadId)}`,
    ].join('\n'),
    mailDraft: draftCardOf(saved, planned, draft),
  };
}
