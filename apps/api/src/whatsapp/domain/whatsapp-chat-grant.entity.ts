import { randomUUID } from 'node:crypto';
import { AggregateRoot, type CreateEntityProps } from '@oppenheimer/backend-ddd/domain';
import type { BotId, OrganizationId, WhatsappChatKind } from '@oppenheimer/shared';

export interface WhatsappChatGrantProps {
  organizationId: OrganizationId;
  /** The linked number the chat is on. */
  accountId: string;
  chatId: string;
  chatKind: WhatsappChatKind;
  chatName: string | null;
  /** The bot that answers in this chat; null for the number's default. */
  botId: BotId | null;
  /** The bot whose tool allowed it, in the owner's own chat with it; null when allowed in Settings. */
  grantedByBotId: BotId | null;
  /**
   * When the person asked the number to stop writing to them: nothing
   * a bot sends goes here until they write again. Null while they have not.
   */
  stoppedAt: Date | null;
}

/**
 * A chat the confirmed owner of a number allowed on it besides their own: a
 * group, or another person. Allowing is who may talk; which bot answers is
 * `botId`, the number's default while it is null.
 */
export class WhatsappChatGrantEntity extends AggregateRoot<WhatsappChatGrantProps> {
  static create(create: CreateEntityProps<WhatsappChatGrantProps>): WhatsappChatGrantEntity {
    return new WhatsappChatGrantEntity(create);
  }

  static allow(props: Omit<WhatsappChatGrantProps, 'stoppedAt'>): WhatsappChatGrantEntity {
    return new WhatsappChatGrantEntity({ id: randomUUID(), props: { ...props, stoppedAt: null } });
  }

  get organizationId(): OrganizationId {
    return this.props.organizationId;
  }
  get accountId(): string {
    return this.props.accountId;
  }
  get chatId(): string {
    return this.props.chatId;
  }
  get chatKind(): WhatsappChatKind {
    return this.props.chatKind;
  }
  get chatName(): string | null {
    return this.props.chatName;
  }
  get botId(): BotId | null {
    return this.props.botId;
  }
  get grantedByBotId(): BotId | null {
    return this.props.grantedByBotId;
  }
  get stoppedAt(): Date | null {
    return this.props.stoppedAt;
  }
  get isStopped(): boolean {
    return this.props.stoppedAt !== null;
  }

  /** The person asked to stop; answers whether that changed anything (a second stop does not). */
  stop(at: Date): boolean {
    if (this.props.stoppedAt) return false;
    this.props.stoppedAt = at;
    this.setUpdatedAt(at);
    return true;
  }

  /** The person wrote again: bots may answer them. Answers whether that changed anything. */
  resume(now: Date): boolean {
    if (!this.props.stoppedAt) return false;
    this.props.stoppedAt = null;
    this.setUpdatedAt(now);
    return true;
  }

  /** The bot that answers in this chat from now on; null for the number's default. */
  answerAs(botId: BotId | null, now: Date): void {
    this.props.botId = botId;
    this.setUpdatedAt(now);
  }

  /** The chat's name as the number last saw it; a chat with none keeps the one it had. */
  seenAs(chatName: string | null): void {
    if (chatName) this.props.chatName = chatName;
  }

  public validate(): void {}
}
