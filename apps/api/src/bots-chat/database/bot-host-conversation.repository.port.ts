import type { BotId, HostId, OrganizationId } from '@oppenheimer/shared';
import type { Option } from 'oxide.ts';

/** Which chat on which host: the conversation's id is the console chat's (the bot's) or a channel's. */
export interface BotHostChat {
  organizationId: OrganizationId;
  botId: BotId;
  conversationId: string;
  hostId: HostId;
}

/**
 * The Claude Code conversation each chat continues on each host, so a turn
 * on the bot's home host resumes its own conversation by id. Clear history
 * erases a bot's rows with the rest of its chats
 * (`BotConversationRepositoryPort.deleteWithin`).
 */
export interface BotHostConversationRepositoryPort {
  /** The conversation the chat continues on the host, or none before its first turn there. */
  find(chat: BotHostChat): Promise<Option<string>>;
  /** Keeps the conversation the host's run reported, replacing an earlier one. */
  remember(chat: BotHostChat, claudeConversationId: string): Promise<void>;
}
