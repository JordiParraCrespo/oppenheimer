import { Inject, Injectable } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import {
  type AccessScope,
  SCOPE_RESOLVER,
  type ScopeResolverPort,
} from '@oppenheimer/backend-authz';
import { type BotId, isLateChannelMessage } from '@oppenheimer/shared';
import type { BotListPage, SoleBotsByName } from '../../bots/database/bot.repository.port';
import { comparableBotName } from '../../bots/domain/bot-list.policy';
import { FindBotsQuery } from '../../bots/queries/find-bots/find-bots.query';
import { FindSoleBotsByNameQuery } from '../../bots/queries/find-sole-bots-by-name/find-sole-bots-by-name.query';
import type { WhatsappAccountRepositoryPort } from '../database/whatsapp-account.repository.port';
import type { WhatsappChatGrantRepositoryPort } from '../database/whatsapp-chat-grant.repository.port';
import type {
  WhatsappMessageRepositoryPort,
  WhatsappMessagesOwed,
} from '../database/whatsapp-message.repository.port';
import { WhatsappContactWroteDomainEvent } from '../domain/events/whatsapp-contact-wrote.domain-event';
import { WhatsappOwnerWroteDomainEvent } from '../domain/events/whatsapp-owner-wrote.domain-event';
import type { WhatsappAccountEntity } from '../domain/whatsapp-account.entity';
import type { WhatsappChatGrantEntity } from '../domain/whatsapp-chat-grant.entity';
import {
  WHATSAPP_LATE_LINE,
  WHATSAPP_NEW_LINE,
  WHATSAPP_NO_BOT_LINE,
  WHATSAPP_OWNER_MOVED_LINE,
  WHATSAPP_STOP_LINE,
  WHATSAPP_STOPPED_LINE,
  type WhatsappOwnerCommand,
  type WhatsappWakingCommand,
  whatsappContactAction,
  whatsappHelpLine,
  whatsappInboundAction,
  whatsappSwitchedLine,
} from '../domain/whatsapp-inbound.policy';
import type {
  WhatsappChatPlace,
  WhatsappMessageDraft,
  WhatsappStoredMessage,
} from '../domain/whatsapp-message.types';
import {
  WHATSAPP_ACCOUNT_REPOSITORY,
  WHATSAPP_CHAT_GRANT_REPOSITORY,
  WHATSAPP_MESSAGE_REPOSITORY,
} from '../whatsapp.di-tokens';
import { WhatsappReplyResolver } from './whatsapp-reply.resolver';

/** What a message of a batch came to, once a "Name:" was matched against the owner's bots. */
export type WhatsappDecidedAction =
  | {
      kind: 'owner';
      command: WhatsappOwnerCommand;
      text: string;
      /** The bot a "Name: …" switched to; null when it named none, or several. */
      switchedTo: { id: BotId; name: string } | null;
      /** A voice note with no caption, heard when the bot is woken. */
      voiceNote: boolean;
      /**
       * It reached us more than `CHANNEL_LATE_AFTER_MINUTES` after it was sent:
       * placed as context, it wakes nothing and gets no line of its own; the
       * batch's newest late one gets `WHATSAPP_LATE_LINE`.
       */
      late: boolean;
      /** The words of the stored message it replies to (`quotedId`), or null. */
      repliesTo: string | null;
    }
  /** Someone else, in a chat the number allows, spoke to it: `botId` answers. */
  | { kind: 'contact'; text: string; botId: BotId }
  /** A person asked the number to stop writing to them: answered with `WHATSAPP_STOPPED_LINE`. */
  | { kind: 'stop' }
  /** The owner wrote from a number that moved to another phone: held. */
  | { kind: 'held' }
  | { kind: 'ignore' };

/** A batch as intake stores it: the drafts (switches resolved) and what each came to. */
export interface WhatsappDecidedBatch {
  drafts: WhatsappMessageDraft[];
  actionOf: (message: Pick<WhatsappMessageDraft, 'chatId' | 'externalId'>) => WhatsappDecidedAction;
}

/**
 * What new messages to a linked number come to, and are answered with besides
 * a bot's turn: the confirmed owner's, in their own chat, and, in a chat the
 * number allows, a contact's that speaks to it (`whatsappContactAction`),
 * which wakes the chat's bot and is answered by nothing else. A
 * "Name: …" switches the chat to the one bot of the owner's with that name
 * (as `comparableBotName` compares names), resolved now so a later rename changes nothing; a name
 * that is no bot's, or several bots', leaves the message as written. The
 * owner's `/help`, `/new`, `/stop`, a bare "Name:" and a message while no
 * bot answers get a fixed line, quoting what they answer. A message that
 * came late (the host was offline) wakes no one: a contact's is stored only,
 * and the owner's newest is answered with one line saying so.
 *
 * A person's "stop" in their own chat (`whatsappContactAction`) stops the
 * chat's grant and is answered by the number with one fixed line; their next
 * message that is not late clears it and is answered as any other.
 * Both are saved before the batch is stored, so the wake it owes finds the
 * chat as it now is.
 */
@Injectable()
export class WhatsappAnswerResolver {
  constructor(
    private readonly queryBus: QueryBus,
    @Inject(SCOPE_RESOLVER) private readonly scopes: ScopeResolverPort,
    private readonly replies: WhatsappReplyResolver,
    @Inject(WHATSAPP_CHAT_GRANT_REPOSITORY)
    private readonly grants: WhatsappChatGrantRepositoryPort,
    @Inject(WHATSAPP_ACCOUNT_REPOSITORY)
    private readonly accounts: WhatsappAccountRepositoryPort,
    @Inject(WHATSAPP_MESSAGE_REPOSITORY)
    private readonly messages: WhatsappMessageRepositoryPort,
  ) {}

  async decide(
    account: WhatsappAccountEntity,
    drafts: readonly WhatsappMessageDraft[],
    now: Date,
  ): Promise<WhatsappDecidedBatch> {
    const raw = drafts.map((draft) => whatsappInboundAction(account, draft));
    const switchedTo = await this.botsNamed(
      account,
      raw.flatMap((action) =>
        action.kind === 'owner' && action.switchName ? [action.switchName] : [],
      ),
    );
    const { answerFor, grants } = await this.contactBots(account, drafts, raw);
    // A message the store already holds (a replay after a lost ack) changes no
    // chat's stop: only what is new may stop or resume it.
    const stored = grants.size
      ? await this.messages.findStored(
          { organizationId: account.organizationId, accountId: account.id },
          drafts.filter((draft) => grants.has(draft.chatId)),
        )
      : new Set<string>();
    const changed = new Set<WhatsappChatGrantEntity>();
    const actions = new Map<string, WhatsappDecidedAction>();
    const decided = drafts.map((draft, index) => {
      const action = raw[index] ?? { kind: 'ignore' };
      if (action.kind === 'held') {
        actions.set(keyOf(draft), { kind: 'held' });
        return draft;
      }
      if (action.kind !== 'owner') {
        const late = isLateChannelMessage(draft.sentAt, now);
        const grant = stored.has(keyOf(draft)) ? undefined : grants.get(draft.chatId);
        const action = contactActionOf(account, draft, answerFor, grants.has(draft.chatId));
        // Only the stop that stopped the chat is answered: a person who says it
        // again hears nothing more from the number.
        const stopped = grant !== undefined && action.kind === 'stop' && grant.stop(now);
        if (stopped) changed.add(grant);
        // Writing again resumes the chat whether or not a bot answers it yet.
        const wrote = whatsappContactAction(account, true, draft).kind === 'contact';
        if (grant && wrote && !late && grant.resume(now)) changed.add(grant);
        const quiet = (late && action.kind === 'contact') || (action.kind === 'stop' && !stopped);
        actions.set(keyOf(draft), quiet ? { kind: 'ignore' } : action);
        return draft;
      }
      const bot = action.switchName
        ? switchedTo.get(comparableBotName(action.switchName))
        : undefined;
      actions.set(keyOf(draft), {
        kind: 'owner',
        command: action.command,
        text: bot || !action.switchName ? action.text : draft.text.trim(),
        switchedTo: bot ? { id: bot.id, name: bot.name } : null,
        voiceNote: action.voiceNote,
        late: isLateChannelMessage(draft.sentAt, now),
        repliesTo: null,
      });
      return bot ? { ...draft, switchesToBotId: bot.id } : draft;
    });
    // One write each: a batch would change what is kept when one fails, and
    // hold several chats' rows at once against a `route` of the same chats.
    for (const grant of changed) await this.grants.save(grant, ['stoppedAt']);
    await this.quoted(account, decided, actions);
    return {
      drafts: decided,
      actionOf: (message) => actions.get(keyOf(message)) ?? { kind: 'ignore' },
    };
  }

  /**
   * The words of the earlier messages the owner's replies quote, read from
   * the batch or what the chat stored (theirs, or the bot's answers): a reply is about
   * that message. One quoting a message no longer kept, or one with no
   * words, replies to nothing the bot can read.
   */
  private async quoted(
    account: WhatsappAccountEntity,
    drafts: readonly WhatsappMessageDraft[],
    actions: Map<string, WhatsappDecidedAction>,
  ): Promise<void> {
    const quotes = drafts.flatMap((draft) => {
      const action = actions.get(keyOf(draft));
      if (action?.kind !== 'owner' || action.command !== 'message' || !draft.quotedId) return [];
      return [{ draft, quoted: { chatId: draft.chatId, externalId: draft.quotedId } }];
    });
    // The batch first: a message and a reply to it can arrive together. A
    // voice note resent in the batch has no transcript there, so the store
    // answers whenever the batch's copy has no words.
    const inBatch = new Map<string, string>();
    for (const draft of drafts) {
      if (!inBatch.has(keyOf(draft))) inBatch.set(keyOf(draft), (draft.text || '').trim());
    }
    const stored = await this.messages.findByExternalIds(
      { organizationId: account.organizationId, accountId: account.id },
      quotes.map(({ quoted }) => quoted).filter((quoted) => !inBatch.get(keyOf(quoted))),
    );
    const inStore = new Map(
      stored.map((message) => [keyOf(message), (message.text || message.transcript || '').trim()]),
    );
    for (const { draft, quoted } of quotes) {
      const action = actions.get(keyOf(draft));
      const words = inBatch.get(keyOf(quoted)) || inStore.get(keyOf(quoted));
      if (words && action?.kind === 'owner') {
        actions.set(keyOf(draft), { ...action, repliesTo: words });
      }
    }
  }

  /**
   * What the batch owes once stored: each owner's message is placed in their
   * chat, and one that asks the chat's bot something (a message with words,
   * `/new`, `/stop`) stages the event that wakes it. Nothing while no owner
   * is confirmed.
   */
  owed(
    account: WhatsappAccountEntity,
    batch: WhatsappDecidedBatch,
  ): WhatsappMessagesOwed | undefined {
    if (!account.ownerPhone) return undefined;
    return {
      answeringBotId: account.answeringBotId,
      isOwners: (draft) => batch.actionOf(draft).kind === 'owner',
      contactEventFor: (message) => {
        const action = batch.actionOf(message);
        return action.kind === 'contact' ? contactEventOf(account, message, action) : null;
      },
      eventFor: (message, place) => {
        const action = batch.actionOf(message);
        if (action.kind !== 'owner' || action.command === 'help' || !place.botId) return null;
        if (action.late) return null;
        if (action.command === 'message' && !action.text && !action.voiceNote) return null;
        return eventOf(
          account,
          message,
          place,
          place.botId,
          action.command,
          action.text,
          action.voiceNote,
          message.media === 'image',
          action.repliesTo,
        );
      },
    };
  }

  /** The fixed lines the new messages are owed, in the order they came. */
  async answer(
    account: WhatsappAccountEntity,
    stored: readonly WhatsappStoredMessage[],
    batch: WhatsappDecidedBatch,
    now: Date,
  ): Promise<void> {
    let late: WhatsappStoredMessage | null = null;
    let held: WhatsappStoredMessage | null = null;
    const botNames = await this.botNames(
      account,
      stored.flatMap((message) => {
        const action = batch.actionOf(message);
        const botId = message.place?.botId;
        return action.kind === 'owner' && action.command === 'help' && botId ? [botId] : [];
      }),
    );
    for (const message of stored) {
      const action = batch.actionOf(message);
      if (action.kind === 'held') {
        held = message;
        continue;
      }
      if (action.kind === 'stop') {
        await this.replies.send(
          account,
          { chatId: message.chatId, quote: { id: message.externalId, senderId: message.senderId } },
          WHATSAPP_STOPPED_LINE,
          null,
        );
        continue;
      }
      if (action.kind !== 'owner' || !message.place) continue;
      if (action.late) {
        late = message;
        continue;
      }
      const line = fixedLineOf(action, message.place, botNames);
      if (!line) continue;
      await this.replies.send(
        account,
        { chatId: message.chatId, quote: { id: message.externalId, senderId: message.senderId } },
        line,
        null,
      );
    }
    if (late) {
      await this.replies.send(
        account,
        { chatId: late.chatId, quote: { id: late.externalId, senderId: late.senderId } },
        WHATSAPP_LATE_LINE,
        null,
      );
    }
    if (held && account.tellOwnerMoved(now) && (await this.accounts.saveOwnerTold(account))) {
      await this.replies.send(
        account,
        { chatId: held.chatId, quote: null },
        WHATSAPP_OWNER_MOVED_LINE,
        null,
      );
    }
  }

  /**
   * The bot that answers each chat of the batch the number allows: the one
   * chosen for it, else the number's default; a chat answered by none (no
   * choice and no default) is left out, so it is stored and wakes no one.
   * Read only when the batch holds a message that is not the owner's own.
   */
  private async contactBots(
    account: WhatsappAccountEntity,
    drafts: readonly WhatsappMessageDraft[],
    raw: readonly { kind: string }[],
  ): Promise<{
    answerFor: ReadonlyMap<string, BotId>;
    grants: ReadonlyMap<string, WhatsappChatGrantEntity>;
  }> {
    const others = drafts.some(
      (draft, index) => !['owner', 'held'].includes(raw[index]?.kind ?? '') && !draft.fromMe,
    );
    if (!others || !account.ownerPhone) return { answerFor: new Map(), grants: new Map() };
    const grants = await this.grants.findAll({
      organizationId: account.organizationId,
      accountId: account.id,
    });
    return {
      answerFor: new Map(
        grants.flatMap((grant) => {
          const botId = grant.botId ?? account.answeringBotId;
          return botId ? [[grant.chatId, botId] as const] : [];
        }),
      ),
      grants: new Map(grants.map((grant) => [grant.chatId, grant])),
    };
  }

  /**
   * The one bot of the owner's each "Name:" names, by `comparableBotName`, asked
   * of the database by name, so a bot past any page is found and two bots
   * of one name are always seen as two: a name that is no bot's, or several
   * bots', is left out. The whole batch's names in one read.
   */
  private async botsNamed(
    account: WhatsappAccountEntity,
    names: readonly string[],
  ): Promise<SoleBotsByName> {
    if (names.length === 0) return new Map();
    return this.queryBus.execute<FindSoleBotsByNameQuery, SoleBotsByName>(
      new FindSoleBotsByNameQuery({
        scope: await this.ownerScope(account),
        names,
        createdByUserId: account.userId,
      }),
    );
  }

  /** The names of the owner's bots of these ids, read by id: the lines that name a chat's bot. */
  private async botNames(
    account: WhatsappAccountEntity,
    ids: readonly BotId[],
  ): Promise<ReadonlyMap<BotId, string>> {
    const wanted = [...new Set(ids)];
    if (wanted.length === 0) return new Map();
    const page = await this.queryBus.execute<FindBotsQuery, BotListPage>(
      new FindBotsQuery({
        scope: await this.ownerScope(account),
        filter: { ids: wanted, createdByUserId: account.userId },
        limit: wanted.length,
      }),
    );
    return new Map(page.items.map((bot) => [bot.id, bot.name]));
  }

  /** What the number's owner reaches in its workspace: their bots are read as them. */
  private ownerScope(account: WhatsappAccountEntity): Promise<AccessScope> {
    return this.scopes.resolve({
      userId: account.userId,
      organizationId: account.organizationId,
      isPlatformAdmin: false,
      hasFullAccess: false,
    });
  }
}

/**
 * What a message that is not the owner's own comes to, given the chats the
 * number allows and who answers each: a stop in any allowed person's chat,
 * even one no bot answers, since a bot's own sends could still reach it.
 */
function contactActionOf(
  account: WhatsappAccountEntity,
  draft: WhatsappMessageDraft,
  answerFor: ReadonlyMap<string, BotId>,
  allowed: boolean,
): WhatsappDecidedAction {
  const botId = answerFor.get(draft.chatId);
  const action = whatsappContactAction(account, allowed, draft);
  if (action.kind === 'stop') return action;
  return action.kind === 'contact' && botId ? { ...action, botId } : { kind: 'ignore' };
}

/** A contact spoke to the number in a chat it allows: what wakes the chat's bot, staged with the message. */
function contactEventOf(
  account: WhatsappAccountEntity,
  message: WhatsappStoredMessage,
  action: Extract<WhatsappDecidedAction, { kind: 'contact' }>,
): WhatsappContactWroteDomainEvent {
  return new WhatsappContactWroteDomainEvent({
    aggregateId: account.id,
    reason: `someone wrote to WhatsApp number ${account.id} in a chat it allows, and bot ${action.botId} answers that chat`,
    organizationId: account.organizationId,
    userId: account.userId,
    accountId: account.id,
    chatId: message.chatId,
    chatKind: message.chatKind,
    chatName: message.chatName,
    senderId: message.senderId,
    senderName: message.senderName,
    messageRowId: message.id,
    seq: message.seq,
    botId: action.botId,
    text: action.text,
    image: message.media === 'image',
  });
}

function keyOf(message: Pick<WhatsappMessageDraft, 'chatId' | 'externalId'>): string {
  return `${message.chatId}/${message.externalId}`;
}

/** The line an owner's message is answered with by Oppenheimer itself, if any. */
function fixedLineOf(
  action: Extract<WhatsappDecidedAction, { kind: 'owner' }>,
  place: WhatsappChatPlace,
  botNames: ReadonlyMap<string, string>,
): string | null {
  if (action.command === 'help') {
    return whatsappHelpLine(place.botId ? (botNames.get(place.botId) ?? null) : null);
  }
  if (!place.botId) return WHATSAPP_NO_BOT_LINE;
  if (action.command === 'new') return WHATSAPP_NEW_LINE;
  if (action.command === 'stop') return WHATSAPP_STOP_LINE;
  if (action.switchedTo && !action.text) return whatsappSwitchedLine(action.switchedTo.name);
  return null;
}

/** The owner wrote to the chat's bot: what wakes it, staged with the message. */
function eventOf(
  account: WhatsappAccountEntity,
  message: WhatsappStoredMessage,
  place: WhatsappChatPlace,
  botId: BotId,
  command: WhatsappWakingCommand,
  text: string,
  voiceNote: boolean,
  image: boolean,
  repliesTo: string | null,
): WhatsappOwnerWroteDomainEvent {
  return new WhatsappOwnerWroteDomainEvent({
    aggregateId: account.id,
    reason: `the owner of WhatsApp number ${account.id} wrote to it (${command}) and bot ${botId} answers that chat`,
    organizationId: account.organizationId,
    userId: account.userId,
    accountId: account.id,
    chatId: message.chatId,
    messageRowId: message.id,
    seq: message.seq,
    botId,
    conversationStartsAt: place.startsAt,
    startsHere: place.startsAt === message.seq,
    command,
    text,
    voiceNote,
    image,
    repliesTo,
  });
}
