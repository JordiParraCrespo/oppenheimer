import { randomUUID } from 'node:crypto';
import {
  AggregateRoot,
  ArgumentInvalidException,
  ArgumentNotProvidedException,
  type CreateEntityProps,
} from '@oppenheimer/backend-ddd/domain';
import {
  BOT_SKILL_BODY_MAX,
  BOT_SKILL_DESCRIPTION_MAX,
  BOT_SKILL_NAME_MAX,
  BOT_SKILL_NAME_PATTERN,
  BOT_SKILL_RESERVED_NAMES,
  BOT_SKILL_WORDS,
  type BotAuthor,
  type BotId,
  type BotSkillWord,
  type OrganizationId,
} from '@oppenheimer/shared';
import { authorOf, type BotActor } from '../bot.types';

export interface BotSkillProps {
  organizationId: OrganizationId;
  botId: BotId;
  /** Lowercase, digits and hyphens: what the person types after `/`. */
  name: string;
  /** When to reach for it, as every turn's prompt lists it. */
  description: string;
  /** The skill itself: the steps, the checks, what to report. */
  body: string;
  /** The person may run it as `/<name>`. */
  userInvocable: boolean;
  /** The prompt lists it, so the bot may use it unasked. */
  modelInvocable: boolean;
  /** Who wrote it last: a person in the console, or the bot through `save_skill`. */
  source: BotAuthor;
  /** The person keeps it out of the curator: never merged away, never archived. */
  pinned: boolean;
  /** When it was put away (not listed, not runnable); null while in use. */
  archivedAt: Date | null;
  /** When `use_skill` read it or a slash command ran it; null for never. */
  lastUsedAt: Date | null;
  /** 1 when it is saved first; one more each time its words change. */
  revision: number;
}

export type BotSkillChange = Partial<
  Pick<BotSkillProps, 'name' | 'description' | 'body' | 'userInvocable' | 'modelInvocable'>
> & {
  /** Kept out of the curator; pinning an archived skill brings it back. */
  pinned?: boolean;
  /** Put away, or brought back. */
  archived?: boolean;
  /** It was used at this time (a merge keeps the latest use of what it merged); never moves back. */
  usedAt?: Date;
};

const SKILL_FIELDS = [
  'name',
  'description',
  'body',
  'userInvocable',
  'modelInvocable',
  'source',
  'pinned',
  'archivedAt',
] as const satisfies readonly (keyof BotSkillProps)[];

/** A column an edit can set on its own. When it was last used is apart: a use never moves it back. */
export type BotSkillEditedField = (typeof SKILL_FIELDS)[number];

type BotSkillWords = Pick<BotSkillProps, BotSkillWord>;

/**
 * A reusable way of doing one task, saved under a name (OpenClaw's skills,
 * Grok Bot's saved skills). A skill nobody may invoke, the person or the bot,
 * would be dead weight in every prompt, so at least one of the two is on.
 */
export class BotSkillEntity extends AggregateRoot<BotSkillProps> {
  /**
   * The columns an edit changed, and only those: of two edits made at once (the
   * bot's new steps, its owner's rename) each writes what it changed, so the
   * later never puts back what the earlier changed from its stale copy.
   */
  private readonly edited = new Set<BotSkillEditedField>();
  private words: BotSkillWords | null = null;

  static create(create: CreateEntityProps<BotSkillProps>): BotSkillEntity {
    return new BotSkillEntity(create);
  }

  static createNew(props: {
    organizationId: OrganizationId;
    botId: BotId;
    name: string;
    description: string;
    body: string;
    userInvocable?: boolean;
    modelInvocable?: boolean;
    actor: BotActor;
  }): BotSkillEntity {
    const skill = new BotSkillEntity({
      id: randomUUID(),
      props: {
        organizationId: props.organizationId,
        botId: props.botId,
        name: props.name.trim(),
        description: props.description.trim(),
        body: props.body.trim(),
        userInvocable: props.userInvocable ?? true,
        modelInvocable: props.modelInvocable ?? true,
        source: authorOf(props.actor).author,
        pinned: false,
        archivedAt: null,
        lastUsedAt: null,
        revision: 1,
      },
    });
    skill.refuseReservedName();
    return skill;
  }

  /** The same skill, with the same source, kept by `botId` (a duplicate of its bot), not yet used or rewritten there. */
  copyFor(botId: BotId): BotSkillEntity {
    return new BotSkillEntity({
      id: randomUUID(),
      props: { ...this.props, botId, lastUsedAt: null, revision: 1 },
    });
  }

  get organizationId(): OrganizationId {
    return this.props.organizationId;
  }
  get botId(): BotId {
    return this.props.botId;
  }
  get name(): string {
    return this.props.name;
  }
  get description(): string {
    return this.props.description;
  }
  get body(): string {
    return this.props.body;
  }
  get userInvocable(): boolean {
    return this.props.userInvocable;
  }
  get modelInvocable(): boolean {
    return this.props.modelInvocable;
  }
  get source(): BotAuthor {
    return this.props.source;
  }
  get pinned(): boolean {
    return this.props.pinned;
  }
  get archivedAt(): Date | null {
    return this.props.archivedAt;
  }
  get archived(): boolean {
    return this.props.archivedAt !== null;
  }
  get lastUsedAt(): Date | null {
    return this.props.lastUsedAt;
  }

  /** The revision that was read, or a new one's first: the write that changes the words counts them. */
  get revision(): number {
    return this.props.revision;
  }

  /** Whether an edit changed its words, which makes a revision. */
  get reworded(): boolean {
    return BOT_SKILL_WORDS.some((word) => this.edited.has(word));
  }

  /** Whether it was written since the revision `base`, which a person read it at. */
  changedSince(base: number): boolean {
    return this.props.revision !== base;
  }

  /** The columns this instance's edits changed, for the write that stores them. */
  get editedFields(): ReadonlySet<BotSkillEditedField> {
    return this.edited;
  }

  /** The words its first edit was made on; null before one. */
  get wordsRead(): BotSkillWords | null {
    return this.words;
  }

  /** Pinned: kept out of the curator. Pinning an archived skill brings it back. */
  pin(pinned: boolean, now: Date): void {
    const before = { ...this.props };
    if (pinned && this.props.archivedAt) this.used(now);
    this.props.pinned = pinned;
    if (pinned) this.props.archivedAt = null;
    this.setUpdatedAt(now);
    this.noteChanges(before);
  }

  /**
   * Put away, or brought back. A pinned skill is never put away. Bringing one
   * back counts as a use, so the curator does not put it away again as unused.
   */
  archive(archived: boolean, now: Date): void {
    const before = { ...this.props };
    if (archived && this.props.pinned) {
      throw new ArgumentInvalidException('A pinned skill cannot be archived; unpin it first');
    }
    if (!archived && this.props.archivedAt) this.used(now);
    this.props.archivedAt = archived ? (this.props.archivedAt ?? now) : null;
    this.setUpdatedAt(now);
    this.noteChanges(before);
  }

  /** Used at `at`; a use never moves its last use back. */
  used(at: Date): void {
    if (!this.props.lastUsedAt || this.props.lastUsedAt < at) this.props.lastUsedAt = at;
  }

  /**
   * Changes any of its parts; whoever changed its words becomes its source.
   * An unpin goes first and a pin last, so unpinning and archiving at once
   * works, and pinning brings back what the same change archived.
   */
  edit(change: BotSkillChange, actor: BotActor, now: Date): void {
    const before = { ...this.props };
    this.words ??= { name: before.name, description: before.description, body: before.body };
    if (change.name !== undefined) this.props.name = change.name.trim();
    if (change.description !== undefined) this.props.description = change.description.trim();
    if (change.body !== undefined) this.props.body = change.body.trim();
    if (change.userInvocable !== undefined) this.props.userInvocable = change.userInvocable;
    if (change.modelInvocable !== undefined) this.props.modelInvocable = change.modelInvocable;
    if (change.usedAt) this.used(change.usedAt);
    if (change.pinned === false) this.pin(false, now);
    if (change.archived !== undefined) this.archive(change.archived, now);
    if (change.pinned === true) this.pin(true, now);
    if (
      change.name !== undefined ||
      change.description !== undefined ||
      change.body !== undefined
    ) {
      this.props.source = authorOf(actor).author;
      // Written even when it is who the copy read names: another edit may have changed it since.
      this.edited.add('source');
    }
    this.setUpdatedAt(now);
    this.validate();
    if (before.name !== this.props.name) this.refuseReservedName();
    this.noteChanges(before);
  }

  /**
   * What changed from `before`. Two rules span two columns, and a change that
   * could break one against a row edited since writes both: a skill turned off
   * for one stays on for the other, and an archived one is not pinned.
   */
  private noteChanges(before: BotSkillProps): void {
    for (const field of SKILL_FIELDS) {
      if (this.props[field] !== before[field]) this.edited.add(field);
    }
    const turnedOff =
      (before.userInvocable && !this.props.userInvocable) ||
      (before.modelInvocable && !this.props.modelInvocable);
    if (turnedOff) this.edited.add('userInvocable').add('modelInvocable');
    const pinnedNow = !before.pinned && this.props.pinned;
    const archivedNow = before.archivedAt === null && this.props.archivedAt !== null;
    if (pinnedNow || archivedNow) this.edited.add('pinned').add('archivedAt');
  }

  /**
   * A name the product holds (`BOT_SKILL_RESERVED_NAMES`) is refused when it is
   * given, never when a row is read: a skill saved under a name before the
   * product reserved it keeps its row and stays the bot's, so loading it must
   * not throw.
   */
  private refuseReservedName(): void {
    if ((BOT_SKILL_RESERVED_NAMES as readonly string[]).includes(this.props.name)) {
      throw new ArgumentInvalidException(
        `A skill cannot be named "${this.props.name}": Oppenheimer uses that name`,
      );
    }
  }

  public validate(): void {
    if (!this.props.organizationId || !this.props.botId) {
      throw new ArgumentNotProvidedException('A skill belongs to a bot');
    }
    if (!BOT_SKILL_NAME_PATTERN.test(this.props.name)) {
      throw new ArgumentInvalidException(
        `A skill is named in lowercase letters, digits and hyphens, at most ${BOT_SKILL_NAME_MAX}`,
      );
    }
    if (!this.props.description || this.props.description.length > BOT_SKILL_DESCRIPTION_MAX) {
      throw new ArgumentInvalidException(
        `A skill's description is 1 to ${BOT_SKILL_DESCRIPTION_MAX} characters`,
      );
    }
    if (!this.props.body || this.props.body.length > BOT_SKILL_BODY_MAX) {
      throw new ArgumentInvalidException(`A skill is 1 to ${BOT_SKILL_BODY_MAX} characters`);
    }
    if (!this.props.userInvocable && !this.props.modelInvocable) {
      throw new ArgumentInvalidException(
        'A skill is run by the person, by the bot, or both: turn one of them on',
      );
    }
  }
}
