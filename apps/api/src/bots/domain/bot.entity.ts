import { randomUUID } from 'node:crypto';
import {
  AggregateRoot,
  ArgumentInvalidException,
  ArgumentNotProvidedException,
  type CreateEntityProps,
} from '@oppenheimer/backend-ddd';
import {
  BOT_AVATAR_COLORS,
  BOT_DESCRIPTION_MAX,
  BOT_FACE_EYES,
  BOT_FACE_HATS,
  BOT_FACE_MOUTHS,
  BOT_NAME_MAX,
  BOT_PERMISSIONS,
  BOT_PROVIDERS,
  BOT_REACTION_STYLES,
  BOT_SECTIONS,
  type BotAvatarColor,
  type BotFace,
  type BotPermission,
  type BotProvider,
  type BotReactionStyle,
  type BotSection,
  type BotUrgentChannel,
  botModelOf,
} from '@oppenheimer/shared';
import type { SessionEffort } from '@oppenheimer/shared/agents';
import type { Placement } from './bot.types';
import { BOT_DEFAULT_PERMISSION } from './bot-creation.policy';
import { resolveBotEngine } from './bot-launch.policy';

export interface BotProps {
  organizationId: string;
  /** Who made it; null once that account is gone. The bot is the workspace's, not theirs. */
  createdByUserId: string | null;
  /** The bot that made it through `create_bot`; null when made in the console, or once that bot is deleted. */
  createdByBotId?: string | null;
  /** What makes its creation happen once: the tool call's key; null for the console's. */
  idempotencyKey?: string | null;
  name: string;
  description: string;
  avatarColor: BotAvatarColor;
  /** The face its owner picked; null (or absent) wears the one its id picks. */
  avatarFace?: BotFace | null;
  /** The flavour of its reactions; null (or absent) for the everyday ones. */
  reactionStyle?: BotReactionStyle | null;
  /** The sidebar group it sits in; null is ungrouped. */
  groupId: string | null;
  /** Its order inside its group, from 0. */
  position: number;
  /** The host its turns run on; null until one is chosen, or once it is removed. */
  homeHostId: string | null;
  /** Who answers it, and so which engine runs its turns. */
  provider: BotProvider;
  /** A model id the provider offers; null runs the provider's default. */
  model: string | null;
  effort: SessionEffort | null;
  permission: BotPermission;
  /** Whether what it decides to remember is saved without asking. */
  learnAutomatically: boolean;
  /** Where its urgent notices also go, in the owner's own chat there; null for the Inbox alone. */
  urgentNoticesTo: BotUrgentChannel | null;
  /** The console sections it shows in beside Employees, each once; none when absent. */
  sections?: readonly BotSection[];
  /** When its chat last had a message, and the start of it; written by the chat, never an edit. */
  lastMessageAt?: Date | null;
  lastMessagePreview?: string | null;
  /** When the bot last wrote words in a chat; written by the chat, never an edit. */
  lastReplyAt?: Date | null;
  /** When the person last read its chat; written by acknowledging, never an edit. */
  acknowledgedAt?: Date | null;
}

export interface CreateBotProps {
  organizationId: string;
  createdByUserId: string;
  name: string;
  description: string;
  avatarColor: BotAvatarColor;
  groupId: string | null;
  homeHostId: string | null;
  provider: BotProvider;
  /** A model id the provider offers; null or absent is the provider's default. */
  model?: string | null;
  /** Kept only when the model offers it. */
  effort?: SessionEffort | null;
  /** Auto (the reviewer) unless named. */
  permission?: BotPermission;
  /** The bot that is creating it, and the key that makes that creation happen once. */
  createdByBotId?: string | null;
  idempotencyKey?: string | null;
  /** None unless named. */
  sections?: readonly BotSection[];
}

export interface BotEdit {
  name?: string;
  description?: string;
  avatarColor?: BotAvatarColor;
  avatarFace?: BotFace | null;
  reactionStyle?: BotReactionStyle | null;
  homeHostId?: string | null;
  provider?: BotProvider;
  model?: string | null;
  effort?: SessionEffort | null;
  permission?: BotPermission;
  learnAutomatically?: boolean;
  urgentNoticesTo?: BotUrgentChannel | null;
  sections?: readonly BotSection[];
}

/** A column an edit can set. */
export type BotEditedField =
  | 'name'
  | 'description'
  | 'avatarColor'
  | 'avatarFace'
  | 'reactionStyle'
  | 'groupId'
  | 'homeHostId'
  | 'provider'
  | 'model'
  | 'effort'
  | 'permission'
  | 'learnAutomatically'
  | 'urgentNoticesTo'
  | 'sections';

/**
 * A bot: who it is, where it sits in the sidebar, where it runs and how it is
 * started. Its documents and its memory are aggregates of their own, so editing
 * what it remembers never rewrites who it is.
 */
export class BotEntity extends AggregateRoot<BotProps> {
  private pendingPlacement: Placement | null = null;
  /**
   * The columns an edit set, and only those: two edits made at once from the
   * console (the colour, then the model) each write what they changed, so the
   * later never puts back what the earlier changed from its stale copy. The
   * provider, model and effort are one setting and are written together.
   */
  private readonly edited = new Set<BotEditedField>();

  static create(create: CreateEntityProps<BotProps>): BotEntity {
    return new BotEntity(create);
  }

  /**
   * A blank bot: its provider's default model unless one is named,
   * approve-for-me unless a level is named, learning on. Placed last in its
   * group. A model the provider does not offer is refused.
   */
  static createNew(props: CreateBotProps): BotEntity {
    const engine = resolveBotEngine(
      { provider: props.provider, model: null, effort: null },
      { model: props.model ?? null, effort: props.effort ?? null },
    );
    const bot = new BotEntity({
      id: randomUUID(),
      props: {
        organizationId: props.organizationId,
        createdByUserId: props.createdByUserId,
        createdByBotId: props.createdByBotId ?? null,
        idempotencyKey: props.idempotencyKey ?? null,
        name: props.name.trim(),
        description: props.description.trim(),
        avatarColor: props.avatarColor,
        groupId: props.groupId,
        position: 0,
        homeHostId: props.homeHostId,
        ...engine,
        permission: props.permission ?? BOT_DEFAULT_PERMISSION,
        learnAutomatically: true,
        urgentNoticesTo: null,
        sections: inSectionOrder(props.sections ?? []),
      },
    });
    bot.pendingPlacement = 'last';
    bot.validate();
    return bot;
  }

  /**
   * A copy of `source` set up as it is (description, face, engine, level, learning,
   * sections), under `name`, on `avatarColor` and on `homeHostId`, placed right after it
   * in its group. Its chat, its memory and where its notices go are its own, so
   * none of them is copied.
   */
  static duplicateOf(
    source: BotEntity,
    copy: {
      createdByUserId: string;
      name: string;
      avatarColor: BotAvatarColor;
      homeHostId: string | null;
    },
  ): BotEntity {
    const bot = new BotEntity({
      id: randomUUID(),
      props: {
        organizationId: source.organizationId,
        createdByUserId: copy.createdByUserId,
        createdByBotId: null,
        idempotencyKey: null,
        name: copy.name.trim(),
        description: source.description,
        avatarColor: copy.avatarColor,
        avatarFace: source.avatarFace,
        reactionStyle: source.reactionStyle,
        groupId: source.groupId,
        position: 0,
        homeHostId: copy.homeHostId,
        provider: source.provider,
        model: source.model,
        effort: source.effort,
        permission: source.permission,
        learnAutomatically: source.learnAutomatically,
        urgentNoticesTo: null,
        sections: source.sections,
      },
    });
    bot.pendingPlacement = source.position + 1;
    bot.validate();
    return bot;
  }

  get organizationId(): string {
    return this.props.organizationId;
  }
  get createdByUserId(): string | null {
    return this.props.createdByUserId;
  }
  get createdByBotId(): string | null {
    return this.props.createdByBotId ?? null;
  }
  get idempotencyKey(): string | null {
    return this.props.idempotencyKey ?? null;
  }
  get name(): string {
    return this.props.name;
  }
  get description(): string {
    return this.props.description;
  }
  get avatarColor(): BotAvatarColor {
    return this.props.avatarColor;
  }
  get avatarFace(): BotFace | null {
    return this.props.avatarFace ?? null;
  }
  get reactionStyle(): BotReactionStyle | null {
    return this.props.reactionStyle ?? null;
  }
  get groupId(): string | null {
    return this.props.groupId;
  }
  get position(): number {
    return this.props.position;
  }
  get homeHostId(): string | null {
    return this.props.homeHostId;
  }
  get provider(): BotProvider {
    return this.props.provider;
  }

  get model(): string | null {
    return this.props.model;
  }
  get effort(): SessionEffort | null {
    return this.props.effort;
  }
  get permission(): BotPermission {
    return this.props.permission;
  }
  get learnAutomatically(): boolean {
    return this.props.learnAutomatically;
  }
  get urgentNoticesTo(): BotUrgentChannel | null {
    return this.props.urgentNoticesTo;
  }
  get sections(): readonly BotSection[] {
    return this.props.sections ?? [];
  }

  get lastMessageAt(): Date | null {
    return this.props.lastMessageAt ?? null;
  }

  get lastMessagePreview(): string | null {
    return this.props.lastMessagePreview ?? null;
  }

  /** Whether it replied since the person last read its chat, or ever, when they never did. */
  get hasUnreadMessage(): boolean {
    const last = this.props.lastReplyAt;
    if (!last) return false;
    const read = this.props.acknowledgedAt;
    return !read || last.getTime() > read.getTime();
  }

  /** Where the next write puts it among its group's bots, when it moved; null when it did not. */
  get placement(): Placement | null {
    return this.pendingPlacement;
  }

  edit(changes: BotEdit): void {
    const { props, edited } = this;
    if (changes.name !== undefined) {
      props.name = changes.name.trim();
      edited.add('name');
    }
    if (changes.description !== undefined) {
      props.description = changes.description.trim();
      edited.add('description');
    }
    if (changes.avatarColor !== undefined) {
      props.avatarColor = changes.avatarColor;
      edited.add('avatarColor');
    }
    if (changes.avatarFace !== undefined) {
      props.avatarFace = changes.avatarFace;
      edited.add('avatarFace');
    }
    if (changes.reactionStyle !== undefined) {
      props.reactionStyle = changes.reactionStyle;
      edited.add('reactionStyle');
    }
    if (changes.homeHostId !== undefined) {
      props.homeHostId = changes.homeHostId;
      edited.add('homeHostId');
    }
    if (changes.permission !== undefined) {
      props.permission = changes.permission;
      edited.add('permission');
    }
    if (changes.learnAutomatically !== undefined) {
      props.learnAutomatically = changes.learnAutomatically;
      edited.add('learnAutomatically');
    }
    if (changes.urgentNoticesTo !== undefined) {
      props.urgentNoticesTo = changes.urgentNoticesTo;
      edited.add('urgentNoticesTo');
    }
    if (changes.sections !== undefined) {
      props.sections = inSectionOrder(changes.sections);
      edited.add('sections');
    }
    if (
      changes.provider !== undefined ||
      changes.model !== undefined ||
      changes.effort !== undefined
    ) {
      // The three are one setting: each is valid only for the others, so they
      // are resolved and written together.
      Object.assign(props, resolveBotEngine(props, changes));
      edited.add('provider').add('model').add('effort');
    }
    this.setUpdatedAt(new Date());
    this.validate();
  }

  /**
   * Put it in `groupId` (null: ungrouped) at `at`. Moving to another group with
   * no index puts it last there; the repository closes up both groups' order.
   */
  moveTo(groupId: string | null, at: Placement | undefined): void {
    const changedGroup = groupId !== this.props.groupId;
    if (!changedGroup && at === undefined) return;
    this.props.groupId = groupId;
    if (changedGroup) this.edited.add('groupId');
    this.pendingPlacement = at ?? 'last';
  }

  /** The columns this instance's edits set, for the write that stores them. */
  get editedFields(): ReadonlySet<BotEditedField> {
    return this.edited;
  }

  /** The write landed; the order it asked for is the stored one. */
  placed(position: number): void {
    this.props.position = position;
    this.pendingPlacement = null;
  }

  public validate(): void {
    const { props } = this;
    if (!props.organizationId) {
      throw new ArgumentNotProvidedException('A bot belongs to an organization');
    }
    if (!props.name || props.name.length > BOT_NAME_MAX) {
      throw new ArgumentInvalidException(`A bot's name is 1 to ${BOT_NAME_MAX} characters`);
    }
    if (props.description.length > BOT_DESCRIPTION_MAX) {
      throw new ArgumentInvalidException(
        `A bot's description is at most ${BOT_DESCRIPTION_MAX} characters`,
      );
    }
    if (!BOT_AVATAR_COLORS.includes(props.avatarColor)) {
      throw new ArgumentInvalidException(`${props.avatarColor} is not an avatar colour`);
    }
    const face = props.avatarFace;
    if (
      face &&
      !(
        BOT_FACE_HATS.includes(face.hat) &&
        BOT_FACE_EYES.includes(face.eyes) &&
        BOT_FACE_MOUTHS.includes(face.mouth)
      )
    ) {
      throw new ArgumentInvalidException(`${JSON.stringify(face)} is not a bot's face`);
    }
    const style = props.reactionStyle;
    if (style && !BOT_REACTION_STYLES.includes(style)) {
      throw new ArgumentInvalidException(`${style} is not a reaction style`);
    }
    if (!BOT_PERMISSIONS.includes(props.permission)) {
      throw new ArgumentInvalidException(`${props.permission} is not a bot's approval level`);
    }
    if (!BOT_PROVIDERS.includes(props.provider)) {
      throw new ArgumentInvalidException(`${props.provider} is not a bot provider`);
    }
    if (botModelOf(props.provider, props.model) === undefined) {
      throw new ArgumentInvalidException(`${props.model} is not a ${props.provider} model`);
    }
    if (!Number.isInteger(props.position) || props.position < 0) {
      throw new ArgumentInvalidException('A position is a whole number from 0');
    }
  }
}

/**
 * Each section once, in the catalog's order, so a stored set reads the same
 * however it was sent. A section the console does not have is refused, never
 * dropped.
 */
function inSectionOrder(sections: readonly BotSection[]): BotSection[] {
  const unknown = sections.find((section) => !BOT_SECTIONS.includes(section));
  if (unknown !== undefined) {
    throw new ArgumentInvalidException(`${unknown} is not a console section`);
  }
  return BOT_SECTIONS.filter((section) => sections.includes(section));
}
