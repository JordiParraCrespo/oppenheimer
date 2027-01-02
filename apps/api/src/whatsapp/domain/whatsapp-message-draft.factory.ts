import type { BotId, WhatsappChatKind } from '@oppenheimer/shared';
import type { WhatsappInbound } from '@oppenheimer/shared/protocol';
import type { WhatsappAccountEntity } from './whatsapp-account.entity';
import type { WhatsappMessageDraft } from './whatsapp-message.types';

/** One message off `whatsapp.messages`, for the account on the host that sent it. */
export function receivedDraftOf(
  account: WhatsappAccountEntity,
  inbound: WhatsappInbound,
): WhatsappMessageDraft {
  return {
    accountId: account.id,
    organizationId: account.organizationId,
    externalId: inbound.id,
    chatId: inbound.chatId,
    chatKind: inbound.chatKind,
    chatName: inbound.chatName ?? null,
    senderId: inbound.senderId,
    senderName: inbound.senderName ?? null,
    fromMe: inbound.fromMe,
    text: inbound.text,
    media: inbound.media ?? null,
    quotedId: inbound.quotedId ?? null,
    sentAt: new Date(inbound.sentAt),
    sentByBotId: null,
    voiceSeconds: inbound.media === 'audio' ? (inbound.voiceSeconds ?? null) : null,
    transcript: null,
    switchesToBotId: null,
    isReply: false,
    mentions: inbound.mentions ?? [],
    quotedSenderId: inbound.quotedSenderId ?? null,
  };
}

/**
 * What went out from the number, as the host answered it, kept beside what
 * it received: a bot's send (`botId`), a bot's answer to the owner
 * (`botId` and `isReply`), or a fixed line Oppenheimer sent itself (no
 * bot), each with the message it quotes, if any.
 */
export function sentDraftOf(props: {
  account: WhatsappAccountEntity;
  chat: { chatId: string; chatKind: WhatsappChatKind; chatName: string | null };
  text: string;
  sent: { id: string; sentAt: Date };
  botId: BotId | null;
  isReply?: boolean;
  quotedId?: string | null;
  /** Set for a voice note: how long it runs. `text` is then what it said. */
  voiceSeconds?: number;
}): WhatsappMessageDraft {
  const { account, chat, sent } = props;
  const voice = props.voiceSeconds !== undefined;
  return {
    accountId: account.id,
    organizationId: account.organizationId,
    externalId: sent.id,
    chatId: chat.chatId,
    chatKind: chat.chatKind,
    chatName: chat.chatName,
    senderId: account.phone ?? 'me',
    senderName: account.displayName,
    fromMe: true,
    text: voice ? '' : props.text,
    media: voice ? 'audio' : null,
    quotedId: props.quotedId ?? null,
    sentAt: sent.sentAt,
    sentByBotId: props.botId,
    voiceSeconds: props.voiceSeconds ?? null,
    transcript: voice ? props.text : null,
    switchesToBotId: null,
    isReply: (props.isReply ?? false) && props.botId !== null,
    mentions: [],
    quotedSenderId: null,
  };
}
