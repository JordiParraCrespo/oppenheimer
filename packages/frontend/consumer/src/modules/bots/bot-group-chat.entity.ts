import type {
  BotGroupChatAuthor,
  BotGroupChatLineKind,
} from '@oppenheimer/shared/schemas/bot-group-chat';

/**
 * A group chat: the person and two to eight of their bots in one room. The
 * members are in the room's answer order; `lastLineAt` orders the list,
 * the room's newest line first.
 */
export class BotGroupChatEntity {
  constructor(
    public readonly id: string,
    public readonly name: string,
    public readonly botIds: readonly string[],
    public readonly lastLineAt: Date,
    public readonly createdAt: Date,
  ) {}
}

/**
 * One line of a room: the person's, or a member's answer. A `failure` is a
 * member that could not answer, `content` saying why. `botId` is null on the
 * person's and on a line of a bot deleted since; `mentions` are the members
 * it named, by id.
 */
export class BotGroupChatLineEntity {
  constructor(
    public readonly id: string,
    public readonly author: BotGroupChatAuthor,
    public readonly kind: BotGroupChatLineKind,
    public readonly botId: string | null,
    public readonly content: string,
    public readonly mentions: readonly string[],
    public readonly createdAt: Date,
  ) {}
}

/**
 * A room as the reader holds it: its lines oldest first (the newest page,
 * and the older ones scrolled up into), whether older lines remain, and
 * which members are answering now or waiting their turn to.
 */
export interface BotGroupChatTranscript {
  readonly lines: readonly BotGroupChatLineEntity[];
  readonly hasOlder: boolean;
  readonly workingBotIds: readonly string[];
}
