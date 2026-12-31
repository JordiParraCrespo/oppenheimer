import { Inject, Injectable } from '@nestjs/common';
import { Duration, Time } from '@oppenheimer/backend-core';
import type { TelegramAccountRepositoryPort } from '../database/telegram-account.repository.port';
import type {
  TelegramMessageRef,
  TelegramMessageRepositoryPort,
} from '../database/telegram-message.repository.port';
import type { TelegramAccountEntity } from '../domain/telegram-account.entity';
import {
  TELEGRAM_LATE_LINE,
  TELEGRAM_LINKED_LINE,
  TELEGRAM_NEW_LINE,
  TELEGRAM_STOP_LINE,
  TELEGRAM_STRANGER_LINE,
  type TelegramInboundAction,
  telegramInboundAction,
} from '../domain/telegram-inbound.policy';
import type { TelegramMessageDraft } from '../domain/telegram-message.types';
import { TELEGRAM_ACCOUNT_REPOSITORY, TELEGRAM_MESSAGE_REPOSITORY } from '../telegram.di-tokens';
import { TelegramReplyResolver } from './telegram-reply.resolver';

/**
 * What new messages to a Telegram bot come to, and are answered with besides a
 * bot's turn: a `start` link's code records its sender as the owner and says
 * so; a stranger, or a code that records nobody, gets one fixed line a day and
 * nothing else; the owner's `/help`, `/new` and `/stop` get theirs; the
 * newest of the owner's late messages gets `TELEGRAM_LATE_LINE`, once.
 */
@Injectable()
export class TelegramAnswerResolver {
  constructor(
    @Inject(TELEGRAM_ACCOUNT_REPOSITORY)
    private readonly accounts: TelegramAccountRepositoryPort,
    @Inject(TELEGRAM_MESSAGE_REPOSITORY)
    private readonly messages: TelegramMessageRepositoryPort,
    private readonly replies: TelegramReplyResolver,
  ) {}

  /**
   * What each message of a batch comes to, in the order they came
   * (`telegramInboundAction`), keyed `chat/id`. A `start` link's code is
   * claimed here, before the messages after it are read, so the owner's
   * first message in the same batch is already theirs; a code that records
   * nobody is a stranger's message. A batch sent again claims nothing more.
   */
  async decide(
    account: TelegramAccountEntity,
    drafts: readonly TelegramMessageDraft[],
  ): Promise<Map<string, TelegramInboundAction>> {
    const now = new Date();
    const actions = new Map<string, TelegramInboundAction>();
    for (const draft of drafts) {
      const action = telegramInboundAction(account, draft, now);
      const decided: TelegramInboundAction =
        action.kind !== 'link'
          ? action
          : (await this.claim(account, action.code, draft, now))
            ? { kind: 'reply', text: TELEGRAM_LINKED_LINE }
            : { kind: 'stranger' };
      actions.set(messageKey(draft), decided);
    }
    return actions;
  }

  /** The fixed lines the new messages are owed, in the order they came. */
  async answer(
    account: TelegramAccountEntity,
    inserted: readonly TelegramMessageDraft[],
    actionOf: (draft: TelegramMessageDraft) => TelegramInboundAction,
  ): Promise<void> {
    const since = Time.fromDate(new Date()).subtract(Duration.days(1)).toDate();
    const strangerChats = inserted
      .filter((draft) => actionOf(draft).kind === 'stranger')
      .map((draft) => draft.chatId);
    const written = await this.messages.chatsWrittenInSince(
      { organizationId: account.organizationId, accountId: account.id },
      [...new Set(strangerChats)],
      since,
    );
    const say = async (draft: TelegramMessageDraft, text: string, replyToId: string | null) => {
      const target = { chatId: draft.chatId, chatName: draft.chatName, replyToId };
      const sentParts = await this.replies.send(account, target, text, null);
      if (sentParts > 0) written.add(draft.chatId);
    };
    let late: TelegramMessageDraft | null = null;
    for (const draft of inserted) {
      const action = actionOf(draft);
      if (action.kind === 'late') {
        late = draft;
      } else if (action.kind === 'stranger') {
        if (!written.has(draft.chatId)) await say(draft, TELEGRAM_STRANGER_LINE, null);
      } else if (action.kind === 'reply') {
        await say(draft, action.text, draft.externalId);
      } else if (action.kind === 'owner' && action.command !== 'message') {
        const line = action.command === 'new' ? TELEGRAM_NEW_LINE : TELEGRAM_STOP_LINE;
        await say(draft, line, draft.externalId);
      }
    }
    if (late) await say(late, TELEGRAM_LATE_LINE, late.externalId);
  }

  /** Whether `/start <code>` recorded its sender as the owner. */
  private async claim(
    account: TelegramAccountEntity,
    code: string,
    draft: TelegramMessageDraft,
    now: Date,
  ): Promise<boolean> {
    const usedCodeHash = account.ownerLinkCodeHash;
    if (!usedCodeHash || !account.claimOwner(code, draft.senderId, now)) return false;
    return this.accounts.saveOwner(account, usedCodeHash);
  }

  /**
   * The words of the earlier messages the owner's replies quote, from the
   * batch or as the chat stored them (theirs, or the bot's answers): a reply is about that
   * message. One quoting a message no longer kept replies to nothing.
   */
  async quoted(
    account: TelegramAccountEntity,
    drafts: readonly TelegramMessageDraft[],
    actionOf: (draft: TelegramMessageDraft) => TelegramInboundAction,
  ): Promise<Map<TelegramMessageDraft, string>> {
    const quoting = drafts.flatMap((draft) => {
      const action = actionOf(draft);
      if (action.kind !== 'owner' || action.command !== 'message' || !draft.replyToId) return [];
      return [{ draft, chatId: draft.chatId, externalId: draft.replyToId }];
    });
    // The batch first: a message and a reply to it can arrive together.
    const texts = new Map(drafts.map((draft) => [messageKey(draft), draft.text]));
    const stored = await this.messages.findByExternalIds(
      { organizationId: account.organizationId, accountId: account.id },
      quoting
        .filter((ref) => !texts.has(messageKey(ref)))
        .map(({ chatId, externalId }) => ({ chatId, externalId })),
    );
    for (const message of stored) texts.set(messageKey(message), message.text);
    return new Map(
      quoting.flatMap(({ draft, ...ref }) => {
        const words = texts.get(messageKey(ref))?.trim();
        return words ? [[draft, words] as const] : [];
      }),
    );
  }
}

/** A message's id is its chat's own, so the two name it together. */
const messageKey = ({ chatId, externalId }: TelegramMessageRef) => `${chatId}/${externalId}`;
