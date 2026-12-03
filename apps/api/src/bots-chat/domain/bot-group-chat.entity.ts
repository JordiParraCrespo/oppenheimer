import { randomUUID } from 'node:crypto';
import {
  AggregateRoot,
  ArgumentInvalidException,
  ArgumentNotProvidedException,
  type CreateEntityProps,
} from '@oppenheimer/backend-ddd';
import {
  BOT_GROUP_CHAT_MEMBERS_MAX,
  BOT_GROUP_CHAT_MEMBERS_MIN,
  BOT_GROUP_CHAT_NAME_MAX,
} from '@oppenheimer/shared';

export interface BotGroupChatProps {
  organizationId: string;
  name: string;
  /** The person who made it: its bots answer them, as every bot answers its maker. */
  createdByUserId: string;
  /** The members by id, in the order the room answers in. */
  memberIds: string[];
  /** When its newest line was written; when it was made, before the first. */
  lastLineAt: Date;
}

/**
 * A group chat: the owner and several of their bots in one room. It holds who
 * is in it and in what order they answer; its lines are rows of their own
 * (`BotGroupChatLine`), and each member's turns run in that member's own
 * conversation in the room.
 */
export class BotGroupChatEntity extends AggregateRoot<BotGroupChatProps> {
  static create(create: CreateEntityProps<BotGroupChatProps>): BotGroupChatEntity {
    return new BotGroupChatEntity(create);
  }

  static createNew(props: {
    organizationId: string;
    createdByUserId: string;
    name: string;
    memberIds: readonly string[];
    now: Date;
  }): BotGroupChatEntity {
    const chat = new BotGroupChatEntity({
      id: randomUUID(),
      props: {
        organizationId: props.organizationId,
        createdByUserId: props.createdByUserId,
        name: props.name.trim(),
        memberIds: [...props.memberIds],
        lastLineAt: props.now,
      },
    });
    chat.validate();
    chat.assertSeating();
    return chat;
  }

  get organizationId(): string {
    return this.props.organizationId;
  }
  get name(): string {
    return this.props.name;
  }
  get createdByUserId(): string {
    return this.props.createdByUserId;
  }
  get memberIds(): readonly string[] {
    return this.props.memberIds;
  }
  get lastLineAt(): Date {
    return this.props.lastLineAt;
  }

  hasMember(botId: string): boolean {
    return this.props.memberIds.includes(botId);
  }

  rename(name: string): void {
    this.props.name = name.trim();
    this.setUpdatedAt(new Date());
    this.validate();
  }

  /** The members, replaced, in their new order. */
  seat(memberIds: readonly string[]): void {
    this.props.memberIds = [...memberIds];
    this.setUpdatedAt(new Date());
    this.validate();
    this.assertSeating();
  }

  /**
   * The members a person seats: 2 to 8. A room read back may hold fewer, once
   * a member bot is deleted (it leaves its rooms); it goes on with the rest.
   */
  private assertSeating(): void {
    const count = this.props.memberIds.length;
    if (count < BOT_GROUP_CHAT_MEMBERS_MIN || count > BOT_GROUP_CHAT_MEMBERS_MAX) {
      throw new ArgumentInvalidException(
        `A group chat holds ${BOT_GROUP_CHAT_MEMBERS_MIN} to ${BOT_GROUP_CHAT_MEMBERS_MAX} bots`,
      );
    }
  }

  public validate(): void {
    const { organizationId, createdByUserId, name, memberIds } = this.props;
    if (!organizationId || !createdByUserId) {
      throw new ArgumentNotProvidedException('A group chat belongs to a person in a workspace');
    }
    if (!name || name.length > BOT_GROUP_CHAT_NAME_MAX) {
      throw new ArgumentInvalidException(
        `A group chat's name is 1 to ${BOT_GROUP_CHAT_NAME_MAX} characters`,
      );
    }
    if (new Set(memberIds).size !== memberIds.length) {
      throw new ArgumentInvalidException('A bot is a member of a group chat once');
    }
  }
}
