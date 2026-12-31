import { randomUUID } from 'node:crypto';
import {
  AggregateRoot,
  ArgumentInvalidException,
  ArgumentNotProvidedException,
  type CreateEntityProps,
} from '@oppenheimer/backend-ddd/domain';
import {
  BOT_MEMORY_FACT_MAX,
  BOT_MEMORY_SCOPES,
  BOT_MEMORY_TIERS,
  type BotAuthor,
  type BotId,
  type BotMemoryScope,
  type BotMemoryTier,
  type OrganizationId,
} from '@oppenheimer/shared';
import { authorOf, type BotActor } from '../bot.types';

export interface BotMemoryFactProps {
  organizationId: OrganizationId;
  botId: BotId;
  content: string;
  /** Who wrote it last: a person in Settings, or the bot through `remember`. */
  source: BotAuthor;
  /** In mind every turn (`profile`), or looked up with `recall` (`log`). */
  tier: BotMemoryTier;
  /** This bot's alone (`bot`), or read by every bot of its owner (`person`). */
  scope: BotMemoryScope;
}

/** A column an edit can set on its own. */
export type BotMemoryFactEditedField = 'content' | 'source' | 'tier' | 'scope';

/** One thing a bot remembers, in a sentence. */
export class BotMemoryFactEntity extends AggregateRoot<BotMemoryFactProps> {
  /**
   * The columns an edit changed, and only those, as for a skill: new words and
   * a move to another tier made at once both hold.
   */
  private readonly edited = new Set<BotMemoryFactEditedField>();

  static create(create: CreateEntityProps<BotMemoryFactProps>): BotMemoryFactEntity {
    return new BotMemoryFactEntity(create);
  }

  static createNew(props: {
    /** The id a client gave it, so a save it sends twice adds it once. */
    id?: string;
    organizationId: OrganizationId;
    botId: BotId;
    content: string;
    actor: BotActor;
    tier?: BotMemoryTier;
    scope?: BotMemoryScope;
  }): BotMemoryFactEntity {
    const fact = new BotMemoryFactEntity({
      id: props.id ?? randomUUID(),
      props: {
        organizationId: props.organizationId,
        botId: props.botId,
        content: props.content.trim(),
        source: authorOf(props.actor).author,
        tier: props.tier ?? 'profile',
        scope: props.scope ?? 'bot',
      },
    });
    fact.validate();
    return fact;
  }

  get organizationId(): OrganizationId {
    return this.props.organizationId;
  }
  get botId(): BotId {
    return this.props.botId;
  }
  get content(): string {
    return this.props.content;
  }
  get source(): BotAuthor {
    return this.props.source;
  }
  get tier(): BotMemoryTier {
    return this.props.tier;
  }
  get scope(): BotMemoryScope {
    return this.props.scope;
  }

  /** The columns this instance's edits changed, for the write that stores them. */
  get editedFields(): ReadonlySet<BotMemoryFactEditedField> {
    return this.edited;
  }

  /**
   * Changes its words, its tier or its scope. New words make whoever wrote
   * them its source; moving it between tiers or scopes, or sending the words it
   * has, does not.
   */
  edit(
    change: { content?: string; tier?: BotMemoryTier; scope?: BotMemoryScope },
    actor: BotActor,
    now: Date,
  ): void {
    const before = { ...this.props };
    const content = change.content?.trim();
    if (content !== undefined && content !== before.content) {
      this.props.content = content;
      this.props.source = authorOf(actor).author;
      // Written even when it is who the copy read names: another edit may have changed it since.
      this.edited.add('source');
    }
    if (change.tier) this.props.tier = change.tier;
    if (change.scope) this.props.scope = change.scope;
    this.setUpdatedAt(now);
    this.validate();
    for (const field of ['content', 'tier', 'scope'] as const) {
      if (this.props[field] !== before[field]) this.edited.add(field);
    }
  }

  public validate(): void {
    if (!this.props.organizationId || !this.props.botId) {
      throw new ArgumentNotProvidedException('A memory fact belongs to a bot');
    }
    if (!this.props.content || this.props.content.length > BOT_MEMORY_FACT_MAX) {
      throw new ArgumentInvalidException(`A memory fact is 1 to ${BOT_MEMORY_FACT_MAX} characters`);
    }
    if (
      !BOT_MEMORY_TIERS.includes(this.props.tier) ||
      !BOT_MEMORY_SCOPES.includes(this.props.scope)
    ) {
      throw new ArgumentInvalidException('A memory fact has a known tier and scope');
    }
  }
}
