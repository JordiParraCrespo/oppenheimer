import type { TelegramInbound } from '@oppenheimer/shared/protocol';
import type { TelegramAccountEntity } from './telegram-account.entity';
import type {
  TelegramChat,
  TelegramChatTarget,
  TelegramMessageDraft,
} from './telegram-message.types';

/** Where a message to a chat goes: the chat, without what was said in it. */
export function chatTargetOf(chat: TelegramChat): TelegramChatTarget {
  return { chatId: chat.chatId, chatKind: chat.chatKind, chatName: chat.chatName };
}

/** One message off `telegram.messages`, for the account on the host that sent it. */
export function receivedDraftOf(
  account: TelegramAccountEntity,
  inbound: TelegramInbound,
): TelegramMessageDraft {
  return {
    accountId: account.id,
    organizationId: account.organizationId,
    externalId: inbound.id,
    chatId: inbound.chatId,
    chatKind: inbound.chatKind,
    chatName: inbound.chatName ?? null,
    senderId: inbound.senderId,
    senderName: inbound.senderName ?? null,
    senderUsername: inbound.senderUsername ?? null,
    fromBot: account.botId !== null && inbound.senderId === account.botId,
    text: inbound.text,
    media: inbound.media ?? null,
    replyToId: inbound.replyToId ?? null,
    sentAt: new Date(inbound.sentAt),
    sentByBotId: null,
  };
}

/** What a bot sent, as the host answered it, kept beside what the Telegram bot received. */
export function sentDraftOf(props: {
  account: TelegramAccountEntity;
  chat: { chatId: string; chatKind: 'direct' | 'group'; chatName: string | null };
  text: string;
  replyToId: string | null;
  sent: { id: string; sentAt: Date };
  /** The Oppenheimer bot that wrote it; null for a fixed line Oppenheimer sent itself. */
  botId: string | null;
}): TelegramMessageDraft {
  const { account, chat, sent } = props;
  return {
    accountId: account.id,
    organizationId: account.organizationId,
    externalId: sent.id,
    chatId: chat.chatId,
    chatKind: chat.chatKind,
    chatName: chat.chatName,
    senderId: account.botId ?? '0',
    senderName: account.displayName,
    senderUsername: account.username,
    fromBot: true,
    text: props.text,
    media: null,
    replyToId: props.replyToId,
    sentAt: sent.sentAt,
    sentByBotId: props.botId,
  };
}
