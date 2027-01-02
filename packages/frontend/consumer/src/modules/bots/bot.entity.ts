import { type AppError, assignProps } from '@oppenheimer/frontend-core/kernel';
import type { SessionEffort } from '@oppenheimer/shared/agents';
import type {
  AutomationPausedReason,
  AutomationRunStatus,
  AutomationSkipReason,
  RoutineNoticeOutcome,
  RoutineRunReport,
} from '@oppenheimer/shared/automations';
import type {
  BotAuthor,
  BotAvatarColor,
  BotDocumentName,
  BotFollowUpStatus,
  BotMemoryScope,
  BotMemoryTier,
  BotPermission,
  BotProvider,
  BotRuntime,
  BotSection,
  BotUrgentChannel,
} from '@oppenheimer/shared/schemas/bot';
import { BOT_DOCUMENT_MAX, BOT_MEMORY_FACT_MAX } from '@oppenheimer/shared/schemas/bot';
import type { ModelProvider } from '@oppenheimer/shared/schemas/model-provider';
import type { AutomationStatus, AutomationTrigger } from '../automations/automation.entity';

type BotAvatarFace = { color: BotAvatarColor };

/**
 * Each entity's `face`, built once. Keyed outside the instance: an own field
 * would change the keys `shareEntities` compares, and a `#field` is missing
 * from the copies `Object.create` makes of an entity.
 */
const faces = new WeakMap<BotEntity, BotAvatarFace>();

/** What a {@link BotEntity} is made from: the fields with a default are optional. */
export type BotEntityProps = Pick<
  BotEntity,
  | 'id'
  | 'name'
  | 'description'
  | 'avatarColor'
  | 'groupId'
  | 'position'
  | 'homeHostId'
  | 'provider'
  | 'model'
  | 'effort'
  | 'permission'
  | 'learnAutomatically'
  | 'createdAt'
  | 'updatedAt'
  | 'lastActivityAt'
> &
  Partial<
    Pick<BotEntity, 'lastMessagePreview' | 'sections' | 'unread' | 'urgentNoticesTo' | 'runtime'>
  >;

/**
 * A bot as the console needs it: who it is, where it sits in the Employees
 * sidebar, the host it runs on and how its turns start. What it is told and
 * what it remembers are read separately ({@link BotDocumentEntity},
 * {@link BotMemoryFactEntity}).
 */
export class BotEntity {
  readonly id!: string;
  readonly name!: string;
  readonly description!: string;
  readonly avatarColor!: BotAvatarColor;
  /** Its sidebar group; `null` is Ungrouped. */
  readonly groupId!: string | null;
  /** Its order inside its group, from 0. */
  readonly position!: number;
  /** The host its turns run on; `null` until one is chosen. */
  readonly homeHostId!: string | null;
  /** Who answers it: Anthropic, GLM or OpenAI. */
  readonly provider!: BotProvider;
  /** A model id its provider offers; `null` runs the provider's default. */
  readonly model!: string | null;
  readonly effort!: SessionEffort | null;
  readonly permission!: BotPermission;
  readonly learnAutomatically!: boolean;
  readonly createdAt!: Date;
  readonly updatedAt!: Date;
  /** When it last changed; from the chat slice, its last message. */
  readonly lastActivityAt!: Date;
  /** The start of its last message; `null` before the first. */
  readonly lastMessagePreview: string | null = null;
  /** The console sections whose sidebar lists it beside Employees, in catalog order. */
  readonly sections: BotSection[] = [];
  /** Whether its chat has a message newer than the person last read it, on any device. */
  readonly unread: boolean = false;
  /** Where its urgent notices also go, in its owner's own chat there; `null` for the Inbox alone. */
  readonly urgentNoticesTo: BotUrgentChannel | null = null;
  /** Where its owner's turns run: in Oppenheimer, or as Claude Code in its home on its home host. */
  readonly runtime: BotRuntime = 'oppenheimer';

  constructor(props: BotEntityProps) {
    assignProps(this, props);
  }

  /**
   * What its avatar draws: its colour, which is its character. One object per
   * instance, so a row that reads it on every render hands its avatar the same
   * prop.
   */
  get face(): BotAvatarFace {
    let face = faces.get(this);
    if (!face) {
      face = { color: this.avatarColor };
      faces.set(this, face);
    }
    return face;
  }

  /**
   * The letters its avatar draws: the first of the first two words ("New Bot"
   * is NB), or the first two letters of a one-word name, upper-cased.
   */
  get initials(): string {
    const words = this.name.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) return '?';
    if (words.length === 1)
      return Array.from(words[0] as string)
        .slice(0, 2)
        .join('')
        .toUpperCase();
    return words
      .slice(0, 2)
      .map((word) => Array.from(word)[0])
      .join('')
      .toUpperCase();
  }
}

/** A group in the Employees sidebar, in the reader's order. */
export class BotGroupEntity {
  constructor(
    public readonly id: string,
    public readonly name: string,
    public readonly position: number,
    public readonly createdAt: Date,
  ) {}
}

/**
 * `SOUL.md` or `INSTRUCTIONS.md` as it stands: the text and the revision a
 * save sends back as `baseRevision`.
 */
export class BotDocumentEntity {
  constructor(
    public readonly name: BotDocumentName,
    public readonly content: string,
    public readonly revision: number,
    public readonly updatedBy: BotAuthor,
    public readonly updatedAt: Date,
  ) {}

  /** Nothing written yet: a new bot's instructions, before it proposes its own. */
  get isBlank(): boolean {
    return this.content.trim() === '';
  }
}

/** One revision in a document's history, newest first. */
export class BotDocumentRevisionEntity {
  constructor(
    public readonly id: string,
    public readonly name: BotDocumentName,
    /** Revision 1 is the one the bot was created with. */
    public readonly revision: number,
    public readonly content: string,
    public readonly author: BotAuthor,
    /** What the writer said about the change; may be empty. */
    public readonly note: string,
    /** The revision whose content this one restored, when it is a revert. */
    public readonly revertedFrom: number | null,
    public readonly createdAt: Date,
  ) {}
}

/** One thing a bot remembers, in a sentence. */
export class BotMemoryFactEntity {
  constructor(
    public readonly id: string,
    public readonly content: string,
    /** Who wrote it last: the reader, or the bot through its tools. */
    public readonly source: BotAuthor,
    /** `profile`: in mind every turn. `log`: looked up with `recall` when needed. */
    public readonly tier: BotMemoryTier,
    /** `bot`: this bot's alone. `person`: about its owner, read by all their bots. */
    public readonly scope: BotMemoryScope,
    /** The bot that keeps it, which is another of the owner's bots for a shared fact. */
    public readonly botId: string,
    public readonly createdAt: Date,
    public readonly updatedAt: Date,
  ) {}

  /** Reworded since it was written. */
  get isEdited(): boolean {
    return this.updatedAt.getTime() !== this.createdAt.getTime();
  }

  /** Kept by another of the owner's bots and shared with this one: read, never changed here. */
  isSharedWith(botId: string): boolean {
    return this.botId !== botId;
  }
}

/**
 * What the reader wrote about themselves for their bots (Settings → Memory,
 * About you): in every bot's prompt, and never changed by a bot.
 */
export interface PersonAbout {
  about: string;
  /** When it was last saved; `null` when it never was. */
  updatedAt: Date | null;
}

/**
 * One page of the facts about the reader that a bot of theirs keeps (Settings
 * → Memory, What your bots learned), newest first, each changed on the bot
 * that keeps it; and how many there are in all.
 */
export interface PersonFactPage {
  facts: BotMemoryFactEntity[];
  /** The cursor of the older facts; null on the last page. */
  nextCursor: string | null;
  total: number;
}

/**
 * One of a bot's skills: a reusable way of doing one task, run by the person as
 * `/<name>` and used by the bot when a request fits.
 */
export class BotSkillEntity {
  constructor(
    public readonly id: string,
    /** What the person types after `/`. */
    public readonly name: string,
    /** When to use it; every turn of the bot lists it. */
    public readonly description: string,
    /** The skill itself, in Markdown. */
    public readonly body: string,
    /** The person may run it as `/<name>`. */
    public readonly userInvocable: boolean,
    /** The bot may use it unasked when a request fits. */
    public readonly modelInvocable: boolean,
    /** Who wrote it last: the reader, or the bot through `save_skill`. */
    public readonly source: BotAuthor,
    public readonly createdAt: Date,
    public readonly updatedAt: Date,
    /** The person keeps it out of the curator's merges and archiving. */
    public readonly pinned = false,
    /** When it was archived: not listed to the bot, not runnable; null while in use. */
    public readonly archivedAt: Date | null = null,
    /** How many times its name, description or steps were written. */
    public readonly revision = 1,
  ) {}

  /** Put away by the curator or the person: Settings lists it apart, with Restore. */
  get archived(): boolean {
    return this.archivedAt !== null;
  }

  /** What the composer's `/` menu inserts. */
  get command(): string {
    return `/${this.name}`;
  }
}

/** A new skill: who may run it is both unless said. */
export interface CreateBotSkillInput {
  name: string;
  description: string;
  body: string;
  userInvocable?: boolean;
  modelInvocable?: boolean;
}

/**
 * A change to a skill; what is left out stays. `pinned` keeps it out of the
 * curator; `archived` puts it away or brings it back. With the
 * `baseRevision` its words were typed over, as a skill's file sends it, newer
 * ones are never replaced unseen.
 */
export type UpdateBotSkillInput = Partial<CreateBotSkillInput> & {
  pinned?: boolean;
  archived?: boolean;
  baseRevision?: number;
};

/** A change to a fact: its words, its tier or its scope; what is left out stays. */
export interface UpdateBotFactInput {
  content?: string;
  tier?: BotMemoryTier;
  scope?: BotMemoryScope;
}

/** `PATCH /bots/:id`: a field left out is unchanged; `null` clears what can be cleared. */
export interface UpdateBotInput {
  name?: string;
  description?: string;
  avatarColor?: BotAvatarColor;
  groupId?: string | null;
  position?: number;
  homeHostId?: string | null;
  /** A new provider with no model runs that provider's default. */
  provider?: BotProvider;
  model?: string | null;
  effort?: SessionEffort | null;
  permission?: BotPermission;
  learnAutomatically?: boolean;
  /** `null` keeps urgent notices in the Inbox alone. */
  urgentNoticesTo?: BotUrgentChannel | null;
  runtime?: BotRuntime;
  /** The whole set; `[]` shows it in Employees only. */
  sections?: BotSection[];
}

/** `PUT /bots/:id/documents/:name`: the text, over the revision the editor loaded. */
export interface SaveBotDocumentInput {
  content: string;
  baseRevision: number;
  note?: string;
}

/** How many characters a document has past what can be saved; 0 while it fits. */
export function documentOverBy(content: string): number {
  return Math.max(0, content.length - BOT_DOCUMENT_MAX);
}

/** The codes the API answers a save over a newer revision with: a document's, and a skill's. */
const REVISION_CONFLICTS: readonly unknown[] = ['BOTS_006', 'BOTS_058'];

/**
 * The revision a document or a skill is at now, when `error` is the API refusing a save
 * because somebody saved it since the editor loaded it; `null` for any other
 * failure. The problem document carries it as `revision`.
 */
export function conflictRevision(error: unknown): number | null {
  const appError = error as Partial<AppError> | null;
  if (!appError || !REVISION_CONFLICTS.includes(appError.code)) return null;
  const revision = appError.problem?.revision;
  return typeof revision === 'number' ? revision : null;
}

/** The code the API answers a save over facts that changed since with. */
const MEMORY_CONFLICT = 'BOTS_057';

/** Whether a fact is still what it was at `seenAt`, its `updatedAt` then; one that is gone is not. */
export function isFactAsRead(fact: BotMemoryFactEntity | null, seenAt: string): boolean {
  return fact?.updatedAt.toISOString() === seenAt;
}

/**
 * Whether a save of the memory was refused because the bot, or another tab,
 * changed or forgot some of the same facts since they were read.
 */
export function isMemoryConflict(error: unknown): boolean {
  return (error as Partial<AppError> | null)?.code === MEMORY_CONFLICT;
}

/** How many characters a fact has past what can be saved; 0 while it fits. */
export function factOverBy(content: string): number {
  return Math.max(0, content.trim().length - BOT_MEMORY_FACT_MAX);
}

/** One of a provider's stored keys: its last characters, and since when it is out of credit, if it is. */
export class ModelProviderKeyEntity {
  constructor(
    public readonly id: string,
    public readonly keyHint: string,
    /** When a call on it was refused for credit or quota; calls move on to the next key meanwhile. */
    public readonly spentAt: Date | null,
  ) {}
}

/**
 * One model provider as the workspace has it: whether a key is stored and its
 * last four characters, and whether a new bot starts on it. The key itself
 * never reaches the console.
 */
export class ModelProviderEntity {
  constructor(
    public readonly provider: ModelProvider,
    public readonly configured: boolean,
    public readonly keyHint: string | null,
    public readonly updatedAt: Date | null,
    /** Exactly one provider is: the one marked, else the key stored first, else Anthropic. */
    public readonly isDefault: boolean,
    /** Every key stored, in the order a call tries them while none is spent. A sign-in is one. */
    public readonly keys: readonly ModelProviderKeyEntity[] = [],
  ) {}
}

/**
 * A ChatGPT sign-in in progress: the code the person types on OpenAI's page,
 * and the sealed handle the console polls with. Nothing in it is a credential
 * the console could use; the tokens stay on the server.
 */
export class ChatgptLoginEntity {
  constructor(
    public readonly flowId: string,
    public readonly userCode: string,
    public readonly verificationUrl: string,
    public readonly intervalSeconds: number,
    public readonly expiresAt: Date,
  ) {}
}

/** Where a ChatGPT sign-in stands, as the dialog draws it. */
export type ChatgptLoginState = 'pending' | 'connected' | 'expired';

/** The code the API answers a poll of a lapsed or refused sign-in with. */
const CHATGPT_LOGIN_EXPIRED = 'BOTS_018';

/** Whether `error` is the API saying the sign-in being polled is over, and a new one is needed. */
export function isChatgptLoginExpired(error: unknown): boolean {
  return (error as Partial<AppError> | null)?.code === CHATGPT_LOGIN_EXPIRED;
}

/** How a routine's latest run went, as its card's "Last" reads it. */
export interface BotRoutineLastRun {
  status: AutomationRunStatus;
  createdAt: Date;
}

/**
 * One recent run of a routine as its card's history reads it: whether it ran
 * (`status`, and why not), how its turn ended for the reader (`report`), and
 * what became of the Inbox notices it sent (`notice`), each on its own.
 */
export interface BotRoutineRun {
  id: string;
  status: AutomationRunStatus;
  skipReason: AutomationSkipReason | null;
  report: RoutineRunReport | null;
  notice: RoutineNoticeOutcome | null;
  createdAt: Date;
}

/**
 * A routine's webhook URL as the Routines tab shows it after it was issued:
 * the start of its token, never the URL or the secret, which are shown once.
 */
export interface BotRoutineWebhook {
  tokenPrefix: string;
  signed: boolean;
  issuedAt: Date;
  lastReceivedAt: Date | null;
}

/** A URL just issued: the one time its full address and signing secret are known. */
export interface IssuedBotRoutineWebhook extends BotRoutineWebhook {
  url: string;
  signingSecret: string | null;
}

/**
 * One of a bot's routines: what it is told, when it runs, whether it is on, and
 * how it last went. The bot makes and changes it in chat; the Routines tab
 * turns it on or off, runs it now or deletes it.
 */
export class BotRoutineEntity {
  constructor(
    public readonly id: string,
    /** The bot that runs it. */
    public readonly botId: string,
    public readonly name: string,
    public readonly prompt: string,
    /** `running` while a run is going, paused or not: the pause is {@link isPaused}. */
    public readonly status: AutomationStatus,
    /** Whether its triggers are paused; a paused routine can still be run now. */
    public readonly isPaused: boolean,
    public readonly nextRunAt: Date | null,
    public readonly triggers: AutomationTrigger[],
    public readonly lastRun: BotRoutineLastRun | null,
    public readonly updatedAt: Date,
    /** Its URL once issued; null before, or after it was revoked. */
    public readonly webhook: BotRoutineWebhook | null = null,
    /** Its latest runs, newest first, skipped ones included. */
    public readonly recentRuns: readonly BotRoutineRun[] = [],
    /** Why it is paused; null when it is not. */
    public readonly pausedReason: AutomationPausedReason | null = null,
  ) {}

  /** When its triggers run it next; null while they are paused or have no run ahead. */
  get comingRunAt(): Date | null {
    return this.isPaused ? null : this.nextRunAt;
  }

  /** Paused for a reason someone has to fix first, not by a person's switch. */
  get pausedForAReason(): boolean {
    return this.pausedReason !== null && this.pausedReason !== 'user';
  }

  /** A run is queued or its turn is running. */
  get isRunning(): boolean {
    return this.status === 'running';
  }

  /** The Gmail accounts its triggers wait on, each once: whose health its card shows. */
  get watchedGmailConnectionIds(): string[] {
    return [
      ...new Set(
        this.triggers.flatMap((trigger) =>
          trigger.source === 'gmail' ? [trigger.connectionId] : [],
        ),
      ),
    ];
  }

  /** It runs on something posted to its URL, so the tab offers one. */
  get hasWebhookTrigger(): boolean {
    return this.triggers.some((trigger) => trigger.source === 'webhook');
  }
}

/**
 * Something the bot promised to check back on (`check_back`), as the chat's
 * activity panel lists it: what it looks at, whether its checks go on, and
 * when the next one is due.
 */
export interface BotFollowUp {
  id: string;
  /** What the bot looks at, in its words. */
  target: string;
  status: BotFollowUpStatus;
  /** When the next check, or the expiry, is due; null once it ended. */
  nextCheckAt: Date | null;
}

/** What `findFollowUps` asks for: one status, and how many of its newest. */
export interface BotFollowUpsQuery {
  status?: BotFollowUp['status'];
  limit?: number;
}

/**
 * The newest of a bot's follow-ups in one status, and how many it has in
 * that status: the panel draws a few and says how many more.
 */
export interface BotFollowUpPage {
  followUps: BotFollowUp[];
  total: number;
}

/** One page of a document's history, newest first, and where the next one starts. */
export interface BotRevisionPage {
  revisions: BotDocumentRevisionEntity[];
  /** The cursor of the older revisions; null on the last page. */
  nextCursor: string | null;
}

/** One page of the bots (or of the bot groups) a search keeps, and how many it keeps in all. */
export interface BotListPage<TRow> {
  items: TRow[];
  total: number;
  /** The next page's number; null on the last. */
  next: number | null;
}

/** Every bot (or bot group) a walk read, and why it ended before the last page (`null` when it did not). */
export interface BotListWalk<TRow> {
  items: TRow[];
  stoppedShort: Error | null;
}
