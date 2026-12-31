import type {
  BotApprovalDecision,
  BotApprovalReach,
  BotApprovalStatus,
  BotAttachment,
  BotFormSpec,
  BotFormStatus,
  BotMessageEvent,
  BotMessageRole,
  BotProvider,
  BotQuestion,
  BotQuestionStatus,
  BotStepOutcomeKind,
  BotSubagentRun,
  BotTurnFailure,
  BotTurnStatus,
} from '@oppenheimer/shared/schemas/bot';
import type { BotStepCause } from '@oppenheimer/shared/schemas/bot-step-cause';
import type { BotMailDraft, MailPlan } from '@oppenheimer/shared/schemas/mail';
import type { Visual } from '@oppenheimer/shared/schemas/visual';

/** One tool call in an activity line: what the bot asked for and what came back. */
export interface BotToolStep {
  callId: string;
  /** The tool, as the bot knows it. */
  name: string;
  input: Record<string, unknown>;
  /** What it answered, cut short; `null` while it runs. */
  output: string | null;
  isError: boolean;
  /** The session the call started, showed, wrote to, answered or waited on, for the chat to name and open; `null` for any other. */
  sessionId: string | null;
  /** The subagents a `delegate` call ran, as they ended; `null` for any other call, and while it runs. */
  subagents: readonly BotSubagentRun[] | null;
  /** Why an asking call ran without a card: a standing grant, or the owner's rule; `null` otherwise. */
  allowedBy: string | null;
  /** The draft a mail call saved in Gmail, for the chat's card; `null` for any other call. */
  mailDraft: BotMailDraft | null;
  /** The visual a `show_visual` call drew, for the chat's card; `null` for any other call. */
  visual: Visual | null;
  /** The system that was limiting our requests when the call ended, and until when; `null` when none. */
  rateLimit: BotToolRateLimit | null;
  /**
   * What became of a call that did not do its work, or may not have: `asked`, on a card and not run; `failed`, refused,
   * never reached its host, ran and failed, ended with an error that has a code, back without what it went for (a
   * page, a forecast), or not known to have gone through, with why. `null` when it did its work, while it runs, when only `output` says why (`isError`), and when `rateLimit` does.
   */
  outcome: BotToolOutcome | null;
}

export interface BotToolOutcome {
  kind: BotStepOutcomeKind;
  reason: string | null;
  /** The reason as a code, said in the reader's language; none when only the words say it (a system's own), on an older step, or for a code this client does not know. */
  cause?: BotStepCause;
}

/** A system limiting a call's requests, and when it may be called again. */
export interface BotToolRateLimit {
  system: string;
  resetAt: Date;
}

/**
 * One line of a bot's chat: your message, the bot's text, an activity line
 * holding a run of tool calls, or an event: what Oppenheimer told the bot for
 * you (an approval decided).
 */
export class BotMessageEntity {
  constructor(
    public readonly id: string,
    /** The turn it belongs to; `null` for an event outside any turn (a routine changed, paused or failed). */
    public readonly turnId: string | null,
    public readonly role: BotMessageRole,
    /** The text; empty for an activity line. */
    public readonly content: string,
    public readonly steps: readonly BotToolStep[],
    public readonly createdAt: Date,
    /** What an event says happened, for the chat to draw; `null` on every other role. */
    public readonly event: BotMessageEvent | null = null,
    /** The images a message of yours carries, in the order you attached them; none on any other. */
    public readonly attachments: readonly BotAttachment[] = [],
    /** Your reaction to it, one emoji; `null` for none. Only your messages and the bot's words take one. */
    public readonly reaction: string | null = null,
    /** The bot's reaction to a message of yours (its `react` tool); `null` for none. */
    public readonly botReaction: string | null = null,
  ) {}

  /** Whether you may react to it: a message of yours, or the bot's words. */
  get reactable(): boolean {
    return this.role === 'user' || this.role === 'assistant';
  }

  /** The same line with `emoji` as your reaction, or none. */
  withReaction(emoji: string | null): BotMessageEntity {
    return new BotMessageEntity(
      this.id,
      this.turnId,
      this.role,
      this.content,
      this.steps,
      this.createdAt,
      this.event,
      this.attachments,
      emoji,
      this.botReaction,
    );
  }
}

/** What the model's context held: the tokens, against its window when the engine knew it. */
export interface BotTurnContext {
  tokens: number;
  window: number | null;
}

/** One of a subscription's usage windows: the share used, 0–100, and when it resets. */
export interface BotPlanWindow {
  usedPercent: number;
  resetsAt: Date | null;
}

/** A subscription's 5-hour and weekly windows (ChatGPT's); each null when left out. */
export interface BotPlanLimits {
  fiveHour: BotPlanWindow | null;
  sevenDay: BotPlanWindow | null;
}

/** A message of yours waiting behind the turn the bot is working on. */
export interface BotWaitingMessage {
  turnId: string;
  text: string;
  /** How many images it carries. */
  images: number;
  /**
   * Sent as a steer: the running turn takes it at its next tool call, and
   * runs it after itself only when it reaches none.
   */
  steer: boolean;
}

/** The room a bot has left, as of its newest turn that said: its context, its plan. */
export interface BotRoomLeft {
  context: BotTurnContext | null;
  planLimits: BotPlanLimits | null;
}

/** One message of yours and what the bot did with it. */
export class BotTurnEntity {
  constructor(
    public readonly id: string,
    public readonly status: BotTurnStatus,
    public readonly provider: BotProvider,
    /** The model it runs on, fixed when it was sent. */
    public readonly model: string,
    /** Why it failed; `null` otherwise. */
    public readonly error: string | null,
    public readonly inputTokens: number,
    public readonly outputTokens: number,
    /** Stop was pressed and the worker has not ended it yet. */
    public readonly cancelRequested: boolean,
    public readonly createdAt: Date,
    public readonly startedAt: Date | null,
    public readonly endedAt: Date | null,
    /** What the context held at its last answer; `null` before one. */
    public readonly context: BotTurnContext | null = null,
    /** A subscription's windows as that answer said them; `null` on an API key. */
    public readonly planLimits: BotPlanLimits | null = null,
    /** What kind of failure it was, as the API recorded it; `null` unless it failed. */
    private readonly recordedFailure: BotTurnFailure | null = null,
    /** Sent as a steer into the turn under way (`BotWaitingMessage.steer`). */
    public readonly steer: boolean = false,
  ) {}

  /** Queued or running: the chat shows it working, and Stop applies to it. */
  get isActive(): boolean {
    return this.status === 'queued' || this.status === 'running';
  }

  /**
   * What kind of failure it was; `null` unless it failed. A turn that failed
   * before the API recorded kinds reads as `other`.
   */
  get failure(): BotTurnFailure | null {
    if (this.status !== 'failed') return null;
    return this.recordedFailure ?? 'other';
  }
}

/** The newest messages of a chat, oldest first, and the turns they belong to. */
export class BotConversationEntity {
  constructor(
    public readonly messages: readonly BotMessageEntity[],
    /** Oldest first; any still queued or running are among them. */
    public readonly turns: readonly BotTurnEntity[],
    /** How many messages the chat holds in all, past this window; activity lines not counted. */
    public readonly messageCount: number,
    /** For each turn still queued or running, how many blocks of text it has stored in all. */
    private readonly textBlocksStored: Readonly<Record<string, number>> = {},
    /** The chat holds messages older than these, a page read before the first. */
    public readonly hasOlder = false,
    /**
     * Where the live window starts in `messages`: those before it are older
     * pages the reader scrolled up into, never something just sent.
     */
    public readonly windowStart = 0,
  ) {}

  /** The same chat with `emoji` as your reaction to message `messageId`, or none. */
  withReaction(messageId: string, emoji: string | null): BotConversationEntity {
    return new BotConversationEntity(
      this.messages.map((message) =>
        message.id === messageId ? message.withReaction(emoji) : message,
      ),
      this.turns,
      this.messageCount,
      this.textBlocksStored,
      this.hasOlder,
      this.windowStart,
    );
  }

  /** When the newest message was written; `null` for an empty chat. */
  get lastMessageAt(): Date | null {
    return this.messages.at(-1)?.createdAt ?? null;
  }

  /** The turn Stop applies to: the running one, else the oldest queued. */
  get activeTurn(): BotTurnEntity | null {
    return (
      this.turns.find((turn) => turn.status === 'running') ??
      this.turns.find((turn) => turn.status === 'queued') ??
      null
    );
  }

  /**
   * Your messages waiting behind the turn the bot is working on, oldest
   * first: the composer holds them, and the transcript draws each once its
   * turn starts. With nothing running, a queued turn is about to start and
   * stays in the transcript; one opened by an event, not a message of yours,
   * stays there too.
   */
  get waitingMessages(): readonly BotWaitingMessage[] {
    if (!this.turns.some((turn) => turn.status === 'running')) return [];
    return this.turns.flatMap((turn) => {
      if (turn.status !== 'queued') return [];
      const message = this.messages.find((m) => m.turnId === turn.id && m.role === 'user');
      return message
        ? [
            {
              turnId: turn.id,
              text: message.content,
              images: message.attachments.length,
              steer: turn.steer,
            },
          ]
        : [];
    });
  }

  /**
   * What you wrote to the bot, newest first, for the composer's Up to recall:
   * your messages with text in this window, a message sent twice in a row
   * once.
   */
  get sentTexts(): readonly string[] {
    const texts: string[] = [];
    for (let i = this.messages.length - 1; i >= 0; i -= 1) {
      const message = this.messages[i];
      if (message?.role !== 'user' || message.content.trim() === '') continue;
      if (texts.at(-1) !== message.content) texts.push(message.content);
    }
    return texts;
  }

  /**
   * The room left as of the newest turn that reported each: its context, and
   * the plan's windows (a turn on an API key reports none, so an older
   * subscription turn's stand).
   */
  get roomLeft(): BotRoomLeft {
    let context: BotTurnContext | null = null;
    let planLimits: BotPlanLimits | null = null;
    for (let i = this.turns.length - 1; i >= 0 && (!context || !planLimits); i -= 1) {
      const turn = this.turns[i];
      context ??= turn?.context ?? null;
      planLimits ??= turn?.planLimits ?? null;
    }
    return { context, planLimits };
  }

  turn(id: string): BotTurnEntity | undefined {
    return this.turns.find((turn) => turn.id === id);
  }

  /**
   * How many blocks of text the turn has stored, which its streamed text is
   * numbered from: the read's own count for a turn still running (a long
   * turn's first blocks can fall outside this window), else its assistant
   * messages with text in the window (an image the bot showed has none).
   */
  storedTextBlocks(turnId: string): number {
    return (
      this.textBlocksStored[turnId] ??
      this.messages.filter(
        (message) =>
          message.turnId === turnId &&
          message.role === 'assistant' &&
          message.content.trim() !== '',
      ).length
    );
  }

  /** The conversation shows the turn ended; one it does not show yet is still running. */
  hasEnded(turnId: string): boolean {
    const turn = this.turn(turnId);
    return turn !== undefined && !turn.isActive;
  }

  /** This conversation holding other lines, as of the same read. */
  withLines(
    messages: readonly BotMessageEntity[],
    turns: readonly BotTurnEntity[],
    messageCount: number,
    hasOlder = this.hasOlder,
    windowStart = this.windowStart,
  ): BotConversationEntity {
    return new BotConversationEntity(
      messages,
      turns,
      messageCount,
      this.textBlocksStored,
      hasOlder,
      windowStart,
    );
  }
}

/**
 * What a Needs input card shows past its line: the call as it will run, the
 * thing it acts on, whether it sends something out of Oppenheimer, why it
 * waits when the call does not say so, and the ways a yes may reach.
 */
export interface BotApprovalDetails {
  input: Readonly<Record<string, unknown>>;
  /** The thing it acts on, named (`acme/docs`); "Always allow for …" offers it. */
  subjectLabel: string | null;
  sharesOutside: boolean;
  /** Why it waits when the call alone does not say: a rule, Auto's reviewer, a check that could not be made, or what a host refused. */
  reviewNote: string | null;
  /** The same as a code; absent on an older card, or a code this client does not know. */
  reviewCause?: BotStepCause;
  /** How far a yes may reach: this call, the call's subject, the tool. */
  reaches: readonly BotApprovalReach[];
  /** How far the yes went, once decided. */
  reach: BotApprovalReach | null;
  /**
   * What the card offers, in the order to draw it, as the API chose them for
   * this call: the only decisions it accepts.
   */
  decisions: readonly BotApprovalDecision[];
}

const NO_APPROVAL_DETAILS: BotApprovalDetails = {
  input: {},
  subjectLabel: null,
  sharesOutside: false,
  reviewNote: null,
  reaches: ['once'],
  reach: null,
  decisions: ['approve', 'deny', 'stop'],
};

/**
 * A Needs input card: one call the bot asked to make, waiting for you, or what
 * you decided about it.
 */
export class BotApprovalEntity {
  constructor(
    public readonly id: string,
    public readonly turnId: string,
    /** The tool, as the bot knows it (`sessions_start`). */
    public readonly tool: string,
    /** What will happen, in words. */
    public readonly summary: string,
    public readonly status: BotApprovalStatus,
    /** What the call answered when it ran; `null` before, and for a no. */
    public readonly result: string | null,
    public readonly createdAt: Date,
    /** What the card shows beyond its line, and how far a yes may reach. */
    public readonly details: BotApprovalDetails = NO_APPROVAL_DETAILS,
    /**
     * The message a send card sends on a yes, exactly; `null` for every other
     * card.
     */
    public readonly mail: MailPlan | null = null,
  ) {}

  get isPending(): boolean {
    return this.status === 'pending';
  }
}

/**
 * A card of questions a bot stopped on (`ask_user`): answered or dismissed, never
 * approved, and nothing runs on it. A card of its own beside approvals; a
 * bot has one card up at a time of either kind.
 */
export class BotQuestionCardEntity {
  constructor(
    public readonly id: string,
    public readonly turnId: string,
    public readonly questions: readonly BotQuestion[],
    /** The card's line: its first question, and how many follow. */
    public readonly summary: string,
    public readonly status: BotQuestionStatus,
    public readonly createdAt: Date,
  ) {}
}

/**
 * A form a bot asked its owner to fill (`ask_form`): submitted or dismissed,
 * never approved, and nothing runs on it. A card of its own beside approvals
 * and questions; a bot has one card up at a time of any kind.
 */
export class BotFormCardEntity {
  constructor(
    public readonly id: string,
    public readonly turnId: string,
    public readonly spec: BotFormSpec,
    public readonly status: BotFormStatus,
    public readonly createdAt: Date,
  ) {}

  /** The form's line in the chat: its title. */
  get title(): string {
    return this.spec.title;
  }
}

/**
 * A Needs input card as the workspace's list across its bots reads it (the
 * Inbox): the card, the bot that asked, and the call's input, where a session
 * it concerns may be named.
 */
export class WorkspaceBotApprovalEntity extends BotApprovalEntity {
  constructor(
    approval: BotApprovalEntity,
    public readonly botId: string,
    public readonly botName: string,
    /** The session the call started, wrote to or answered on a yes; null before. */
    public readonly sessionId: string | null,
    /** The call exactly as it will run on a yes. */
    public readonly input: Readonly<Record<string, unknown>>,
  ) {
    super(
      approval.id,
      approval.turnId,
      approval.tool,
      approval.summary,
      approval.status,
      approval.result,
      approval.createdAt,
      approval.details,
      approval.mail,
    );
  }

  /**
   * The session this card concerns: the one it reached, or the one its call
   * names (`session_id`), else none.
   */
  get concernsSessionId(): string | null {
    if (this.sessionId) return this.sessionId;
    const named = this.input.session_id ?? this.input.sessionId;
    return typeof named === 'string' && named ? named : null;
  }
}

/**
 * A bot's latest line to the person (its `notify` tool), as the workspace's
 * list across its bots reads it (the Inbox). Each notice has an id of its own,
 * so a mark on one never hides the next.
 */
export class WorkspaceBotNoticeEntity {
  constructor(
    public readonly id: string,
    public readonly botId: string,
    public readonly botName: string,
    public readonly text: string,
    /** When it came. */
    public readonly at: Date,
  ) {}
}
