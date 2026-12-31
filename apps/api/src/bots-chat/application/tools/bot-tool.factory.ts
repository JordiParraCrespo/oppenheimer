import type { BotEngineTool, BotEngineToolResult, BotTurnImage } from '@oppenheimer/backend-agents';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { AppError, type Clock, upstreamRateLimitOf } from '@oppenheimer/backend-core';
import { ExceptionBase } from '@oppenheimer/backend-ddd';
import type {
  BotAttachment,
  BotMailDraft,
  BotPermission,
  BotSubagentRun,
  BotToolGroup,
  BotTurnLane,
  BotTurnOrigin,
  Scope,
  Visual,
} from '@oppenheimer/shared';
import { z } from 'zod';
import { AutomationErrors } from '../../../automations/domain/automations.errors';
import { BotErrors } from '../../../bots/domain/bots.errors';
import { TelegramErrors } from '../../../telegram/domain/telegram.errors';
import { WhatsappErrors } from '../../../whatsapp/domain/whatsapp.errors';
import {
  ALLOWED_BY_DATA_KEY,
  askedForApproval,
  waitingForApproval,
} from '../../domain/approvals/bot-approval.policy';
import {
  approvalPlan,
  type BotApprovalReview,
  type BotApprovalVerdict,
  decideApproval,
} from '../../domain/approvals/bot-approval-decision.policy';
import {
  AutoReviewIncompleteError,
  autoAllowedLine,
  autoLeft,
} from '../../domain/approvals/bot-auto-review.policy';
import { ruleAllowedLine, rulesToReview } from '../../domain/approvals/bot-rule-review.policy';
import { type BotToolSubject, fitSubject } from '../../domain/approvals/bot-tool-permission.entity';
import {
  type BotPermissions,
  type BotToolTraits,
  grantFor,
  permissionNameOf,
  permissionNamesOf,
  toolDecision,
} from '../../domain/approvals/bot-tool-permission.policy';
import { QUIET_DATA_KEY } from '../../domain/follow-ups/bot-routine.policy';
import { MAIL_DRAFT_DATA_KEY } from '../../domain/messages/bot-mail-draft.policy';
import { SHOWN_IMAGES_DATA_KEY } from '../../domain/messages/bot-shown-image.policy';
import { type BotStepCause, causeOf } from '../../domain/messages/bot-step-cause.policy';
import {
  ASKED,
  type BotStepOutcome,
  erredBecause,
  failedBecause,
  STEP_OUTCOME_DATA_KEY,
} from '../../domain/messages/bot-step-outcome.policy';
import { VISUAL_DATA_KEY } from '../../domain/messages/bot-visual.policy';
import { promptText } from '../../domain/tools/bot-prompt-text.policy';
import { fitToolOutput } from '../../domain/tools/bot-tool-text.policy';
import {
  type BotRateLimit,
  RATE_LIMIT_DATA_KEY,
  rateLimitData,
  rateLimitedLine,
} from '../../domain/turns/bot-rate-limit.policy';
import { SUBAGENT_DATA_KEY } from '../../domain/turns/bot-subagent.policy';
import type { BotTurnBudget } from '../../domain/turns/bot-turn-budget.policy';
import type { BotApprovalRequesterPort } from '../approvals/bot-approval-requester.port';
import type { BotAutoReviewer } from '../approvals/bot-auto-reviewer.factory';
import type { BotRuleReviewer } from '../approvals/bot-rule-reviewer.factory';

/**
 * What a tool's call acts with: the owner's scope, the bot, the turn, the
 * sender's zone. It holds no way to ask, so a call made with it alone, an
 * approved call carried out, can never raise another card.
 */
export interface BotToolCallContext {
  /** The bot's owner's scope, resolved for this turn (`BotOwnerScopeResolver`). */
  owner: AccessScope;
  organizationId: string;
  botId: string;
  /** The conversation the turn runs in: the bot's id for its console chat. */
  conversationId: string;
  turnId: string;
  homeHostId: string | null;
  /** The sender's IANA zone; times a tool writes are in it. */
  timeZone: string;
  /**
   * The bot's approval preset: `auto` (Auto)
   * runs what stays inside Oppenheimer and asks for what reaches outside it;
   * `full` runs everything.
   */
  permission: BotPermission;
  /** What this turn may still spend on calls a tool limits per turn. */
  budget: BotTurnBudget;
  /** Why the turn exists; a tool offered only to some turns reads it (`notOn`). */
  origin?: BotTurnOrigin;
  /** Tells a tool what time it is, for a call no class with a `Clock` of its own answers. */
  clock: Clock;
  /**
   * Whose words the turn answers: `owner` for the person's own, `bots` for
   * another bot's, `background` for nobody's (`ownerOnlyOn`).
   */
  lane?: BotTurnLane;
  /**
   * The slash command the person's message ran, when the turn opens with
   * one (`/schedule`): a tool may read it as the person's own ask
   * (`routineCallAsks`). Null for any other turn.
   */
  ranCommand?: string | null;
  /**
   * The scopes of the credential the turn was sent with; null for a browser
   * session. What a tool saves to act later (a routine) keeps them, so a
   * token reaches no further through the bot than through a message.
   */
  credentialScopes: readonly Scope[] | null;
  /**
   * Whether the turn's model reads images, so a tool may answer with one (a
   * screenshot). Absent where no model reads the answer: an approved call
   * carried out after its turn.
   */
  seesImages?: boolean;
  /**
   * Runs `delegate`'s children inside this turn (`BotSubagentRunnerFactory`).
   * Absent where no child may start: a child's own tools, and an approved
   * call carried out after its turn, so delegation is one level deep.
   */
  subagents?: BotSubagentRunner;
}

/** One task a `delegate` call hands a child, with the context the bot chose to give it. */
export interface BotSubagentTask {
  task: string;
  context?: string;
}

/**
 * Runs a turn's children, in parallel and bounded, each to an end it
 * reports. Given the `delegate` call's id, it shows the chat where each
 * child is as it goes.
 */
export interface BotSubagentRunner {
  run(
    tasks: readonly BotSubagentTask[],
    signal: AbortSignal,
    callId?: string,
  ): Promise<BotSubagentRun[]>;
}

/**
 * Whether the call's turn answers in a channel's chat (WhatsApp, Telegram)
 * rather than the console's: there the chat draws none of the call's data
 * (a session's button), only the words the bot writes.
 */
export function inChannel(context: BotToolCallContext): boolean {
  return context.conversationId !== context.botId;
}

/**
 * A call of another tool that would let through what a call was refused: the
 * host's screen switched on, a program added to its allowlist.
 */
export interface BotToolFix {
  tool: string;
  input: Record<string, unknown>;
  /** What stands in the way; the fix's card says it. */
  why: BotStepCause;
}

/** Puts a fix to the owner on a card: what the model reads then, or null when no card was raised. */
export type BotFixRequester = (fix: BotToolFix) => Promise<string | null>;

/** A turn's context: a call's, and where an asking tool's call goes under Auto. */
export interface BotToolContext extends BotToolCallContext {
  approvals: BotApprovalRequesterPort;
  /**
   * Asks the owner for the fix a refused call names. Absent where no card may
   * be raised (a child's tools): the refusal's own words stand.
   */
  requestFix?: BotFixRequester;
  /**
   * What the owner set for the bot's tools, read when the
   * turn started: each tool's decision, the standing grants, the rules.
   */
  permissions: BotPermissions;
  /**
   * Reads an asking call against the owner's rules, when there are rules
   * that could change it. Absent where no rule is read (a child's tools).
   */
  reviewer?: BotRuleReviewer;
  /**
   * Under Auto, decides whether a call that would ask runs
   * without the owner (`bot-auto-review.policy.ts`). Absent on every other
   * preset, and where no call asks (a child's tools).
   */
  autoReviewer?: BotAutoReviewer;
  /**
   * The turn runs on the bot's home host, where its memory, documents and
   * skills are files: the tools for them are not offered there.
   */
  onHost?: boolean;
}

/**
 * The context an approved call is carried out with: no requester, so it
 * cannot ask again, and the approval it carries out, which keys its effect
 * (the same approval starts one session however often its job is retried).
 */
export interface ApprovedCallContext extends BotToolCallContext {
  approvalId: string;
  /**
   * Claims the call's one outside write. A tool whose write takes no key a
   * second attempt could repeat awaits it right before sending; it throws when
   * the write was begun before, and nothing may be sent then.
   */
  startWrite: () => Promise<void>;
}

/** What a tool's `run` is given beside the turn's own context. */
export type BotToolRunContext = BotToolCallContext &
  Partial<Pick<ApprovedCallContext, 'approvalId' | 'startWrite'>> & { callId?: string };

/**
 * A tool's answer with the session its call reached, apart from its words:
 * the chat names and opens the session from this, never from the words.
 */
export interface BotToolAnswer {
  content: string;
  /** The session it started, showed, wrote to, answered or waited on. One it only read about is not reached. */
  sessionId?: string;
  /** The children a `delegate` call ran, for the chat to show under its line. */
  subagents?: readonly BotSubagentRun[];
  /** The images a `show_image` call stored, for the chat to show the person. */
  images?: readonly BotAttachment[];
  /** The draft a mail call saved in Gmail, for the chat to draw as a card. */
  mailDraft?: BotMailDraft;
  /** The visual a `show_visual` call drew, checked, for the chat to draw as a card. */
  visual?: Visual;
  /** The limit that stopped the call partway, when one did (`bot-rate-limit.policy.ts`). */
  rateLimit?: BotRateLimit;
  /** Why the call did not do its work, or may not have, though it answered: a refusal, a silent host, an exit code. */
  outcome?: BotStepOutcome | null;
  /**
   * The call ends the turn with nothing for the person, as `nothing_to_report`
   * does (`QuietTurn`): a follow-up's check that found nothing they hear.
   */
  quiet?: boolean;
  /**
   * Images the model reads with the words (a screenshot), and nothing else
   * does: they are not stored and the chat does not show them. Only for a
   * turn whose `seesImages` is true.
   */
  modelImages?: readonly BotTurnImage[];
  /** Nothing was done, and this other call would let it through: the owner is asked for it. */
  fix?: BotToolFix | null;
}

/** An answer that did not do the work: the words for the model, and why, for the person's chat. */
export const notDone = (content: string, why: BotStepCause | string): BotToolAnswer => ({
  content,
  outcome: failedBecause(why),
});

/** A call that ended with an error of ours: what the model reads, and why for the person's chat. */
export const toolError = (content: string, cause: BotStepCause) => ({
  content,
  isError: true as const,
  outcome: erredBecause(content, cause),
});

/** Why a card was not put up, for the person's chat: one of the bot's is up already. */
export const CARD_WAITING = causeOf('cardWaiting');

/** What a call ended with: the words the model reads, and the session it reached, if any. */
export interface BotToolResult {
  content: string;
  isError: boolean;
  sessionId?: string;
  subagents?: readonly BotSubagentRun[];
  images?: readonly BotAttachment[];
  mailDraft?: BotMailDraft;
  visual?: Visual;
  /** The limit the call met, before or partway through its work. */
  rateLimit?: BotRateLimit;
  /** Why it did not do its work (`BotToolAnswer.outcome`). */
  outcome?: BotStepOutcome;
  /** The call leaves the turn quiet (`BotToolAnswer.quiet`). */
  quiet?: boolean;
  /** Images for the model alone (`BotToolAnswer.modelImages`). */
  modelImages?: readonly BotTurnImage[];
  /** What would let a refused call through (`BotToolAnswer.fix`). */
  fix?: BotToolFix;
}

/** One tool as an area declares it: a name, what it does, its input, and what it runs. */
export interface BotToolSpec<Input extends z.ZodType> {
  /** snake_case. */
  name: string;
  /**
   * The first sentence says what it does (the prompt's list shows it); then
   * when to use it rather than a sibling, its limits as numbers, and what an
   * empty answer does and does not mean.
   */
  description: string;
  input: Input;
  /**
   * The credential scope a call needs, as the route the tool stands in for
   * requires it. A turn sent through an API token or OAuth grant is offered
   * only the tools its scopes cover; a browser session, all of them.
   */
  scope: Scope;
  /**
   * The tool reaches outside Oppenheimer (it starts or stops work on a host,
   * posts to GitHub, creates a bot): under Ask for approval it asks the owner
   * first, and under Auto the reviewer reads the call before it
   * does. Its validated call becomes a Needs input card, the model is told
   * to end its turn, and the call runs only when the owner approves it.
   * `'always'` skips the reviewer and asks under Auto too, until
   * the owner allows it (Settings, or a card's "always"): what the reviewer
   * alone must not let run (trashing mail). Full access runs it. `'pinned'`
   * asks as `'always'` does, and runs only as `normalize` pinned the call,
   * under Full access too, where it raises no card: what must run as the
   * person would have seen it (a send's plan, a submit's details). With
   * `perCallOnly`, nothing makes it standing (mail sent from their address).
   */
  asks?: boolean | 'always' | 'pinned';
  /**
   * The tool only reads: it starts, changes and sends nothing, so a
   * `delegate` child may be offered it. Never set beside `asks`.
   */
  readOnly?: boolean;
  /**
   * Every call is decided on its own (merging: it cannot be undone): no
   * Allow in Settings, and a card offers only "this call". Only with `asks`.
   */
  perCallOnly?: boolean;
  /**
   * Whether this call reaches further than the tool's standing grants were
   * given for (a session at full access, where the tool's default is approve
   * for me): such a call is decided on its own, under Ask for approval and
   * Auto and past every grant, Settings' Allow, rule and the
   * reviewer, on a card that offers only this call. Full access runs it. Only with `asks`. It may read what the call acts on (the
   * dialog an answer lets through).
   */
  escalates?(input: z.output<Input>, context: BotToolCallContext): boolean | Promise<boolean>;
  /** A call sends what it carries out of Oppenheimer (a comment on GitHub); the card says so. */
  sharesOutside?: boolean;
  /**
   * The turns not offered the tool, by why they exist: a goal's continuation
   * is not offered `set_goal`, so a goal never renews itself. The prompt's
   * list and the turn's tools read the same filter.
   */
  notOn?: readonly BotTurnOrigin[];
  /**
   * Offered only on the owner's own turns of these origins: a tool that acts
   * for the owner on what only they may decide (`allow_whatsapp_chat`). Their
   * own turn is one in the owner's lane, sent without an API token or OAuth
   * grant; another bot's message (a `message` turn in the `bots` lane), a
   * routine's run, a token's message and a `delegate` child's turn are not.
   * `ownersOwnTurn` decides it.
   */
  ownerOnlyOn?: readonly BotTurnOrigin[];
  /**
   * Offered only on a turn a person is waiting on (`BOT_ATTENDED_ORIGINS`):
   * a tool that needs someone to answer it, never on a routine's run, a
   * wake or a goal's continuation.
   */
  attendedOnly?: boolean;
  /**
   * The one thing a call acts on, when there is one: the repository a
   * comment goes to, the session a stop ends. A card offers to always allow
   * the tool on it, and a grant for it lets the next call run. From the
   * input as `normalize` left it; a throw or a null names none.
   */
  subject?(
    input: z.output<Input>,
    context: BotToolCallContext,
  ): Promise<BotToolSubject | null> | BotToolSubject | null;
  /**
   * What the card says the call will do, in words, from its input: "Start
   * Claude Code on build-02 in acme/xrp-mobile: Fix the failing test".
   * Required with `asks`. A `BotToolRefusal` refuses the call before any
   * card is raised; any other throw falls back to the tool and its input.
   */
  summarize?(input: z.output<Input>, context: BotToolCallContext): Promise<string> | string;
  /**
   * An asking tool's call as the card stores it, with every default it
   * resolves from what may change while the card waits written out, so a
   * yes runs what the card showed. The card's line is drawn from it, and a
   * `BotToolRefusal` refuses the call before any card. Optional: without
   * it the validated input is stored as given.
   */
  normalize?(
    input: z.output<Input>,
    context: BotToolCallContext,
  ): Promise<z.output<Input>> | z.output<Input>;
  /**
   * Answers labelled text, ids inline, or a `BotToolAnswer` when the call
   * reached a session; a throw becomes an error result the model reads.
   * `context.approvalId` is set when it carries out an approval;
   * `context.callId` is the call's id in the turn, when the engine names it.
   */
  run(
    input: z.output<Input>,
    context: BotToolRunContext,
    signal: AbortSignal,
  ): Promise<string | BotToolAnswer>;
}

/** A declared tool, ready to be bound to a turn. */
export interface BotToolDefinition {
  readonly name: string;
  readonly description: string;
  readonly scope: Scope;
  /** Whether it only reads, so a child may be offered it. */
  readonly readOnly: boolean;
  /** What the permission layer reads of it (`BotToolTraits`). */
  readonly traits: BotToolTraits;
  /**
   * The same traits under each name the tool's permission is kept under:
   * one per place for a tool kept apart per place (`BOT_TOOL_PLACES`), else
   * `traits` alone. Settings lists a row for each.
   */
  readonly permissions: readonly BotToolTraits[];
  /**
   * The traits a call is decided by, from its input as stored: the ones for
   * the place it names, or null for a placed tool's call that names none.
   */
  traitsFor(input: Record<string, unknown>): BotToolTraits | null;
  readonly sharesOutside: boolean;
  /** The turns not offered the tool (`BotToolSpec.notOn`). */
  readonly notOn: readonly BotTurnOrigin[];
  /** The origins of the owner's own turns the tool is kept to; null for any (`BotToolSpec.ownerOnlyOn`). */
  readonly ownerOnlyOn: readonly BotTurnOrigin[] | null;
  /** Offered only on a turn a person is waiting on (`BotToolSpec.attendedOnly`). */
  readonly attendedOnly: boolean;
  /** The tool for one turn; an asking tool asks first under Auto. */
  bind(context: BotToolContext): BotEngineTool;
  /**
   * Raises the card for a call no model made, a fix for one that was
   * refused: checked and normalized as the model's would be. Throws, raising
   * none, for an input the tool does not take. Answers what the card says, or
   * the line of the one already waiting.
   */
  ask(
    input: Record<string, unknown>,
    context: BotToolContext,
    because: BotStepCause,
  ): Promise<{ status: 'requested' | 'waiting'; summary: string }>;
  /**
   * Carries out an approved call: the stored input, already validated when
   * the card was raised, straight to the tool's run, with no asking.
   */
  runApproved(
    input: Record<string, unknown>,
    context: ApprovedCallContext,
    signal: AbortSignal,
  ): Promise<BotToolResult>;
}

/** What an area of the API offers bots: one class per area, each a list of tools. */
export interface BotToolArea {
  /** The group Settings → Permissions lists the area's tools under. */
  readonly group: BotToolGroup;
  definitions(): readonly BotToolDefinition[];
}

/**
 * A call's `limit`: how many it answers, from 1 to `max`, `fallback` when left
 * out. The schema is one shape for every area; `describe` is the area's own
 * words for it, given the two bounds as text.
 */
export function toolLimit(
  max: number,
  fallback: number,
  describe: (bounds: { max: string; fallback: string }) => string,
) {
  return z
    .number()
    .int()
    .min(1)
    .max(max)
    .default(fallback)
    .describe(describe({ max: String(max), fallback: String(fallback) }));
}

/**
 * Turns a spec into a tool both engines can run: the input checked against
 * its schema (a bad call comes back as an error the model can correct), the
 * answer cut to a size a prompt can hold, and an `AppError` read back as its
 * code, title and detail rather than a bare message. An asking tool is the
 * same tool behind `decidedFirst`.
 */
export function defineBotTool<Input extends z.ZodType>(
  spec: BotToolSpec<Input>,
): BotToolDefinition {
  if (spec.asks && spec.readOnly) {
    throw new Error(`${spec.name} cannot both ask first and be read-only.`);
  }
  if (spec.perCallOnly && !spec.asks) {
    throw new Error(`${spec.name} is per call only, so it must ask first.`);
  }
  if (spec.escalates && !spec.asks) {
    throw new Error(`${spec.name} can escalate a call, so it must ask first.`);
  }
  // A tool that always asks skips the reviewer, until the owner allows it.
  const pinned = spec.asks === 'pinned';
  const always = spec.asks === 'always' || pinned;
  const traits: BotToolTraits = {
    name: spec.name,
    asks: spec.asks === true || always,
    perCallOnly: spec.perCallOnly === true,
    ...(always && { always }),
    ...(pinned && { pinned }),
  };
  const permissions = permissionNamesOf(spec.name).map((name) =>
    name === traits.name ? traits : { ...traits, name },
  );
  const traitsFor = (input: Record<string, unknown>): BotToolTraits | null => {
    const name = permissionNameOf(spec.name, input);
    return permissions.find((each) => each.name === name) ?? null;
  };
  // A tool kept apart per place is decided call by call, by the place each call names.
  const placed = permissions.length > 1 || permissions[0] !== traits;
  const { $schema: _dialect, ...inputSchema } = z.toJSONSchema(spec.input, {
    io: 'input',
    // Zod writes a discriminated union as `oneOf`, a keyword not every model's
    // tool schemas take; the discriminator makes `anyOf` say the same.
    override: ({ jsonSchema }) => {
      if (!jsonSchema.oneOf) return;
      jsonSchema.anyOf = jsonSchema.oneOf;
      delete jsonSchema.oneOf;
    },
  });
  const call = async (
    input: z.output<Input>,
    context: BotToolRunContext,
    signal: AbortSignal,
  ): Promise<BotToolResult> => {
    try {
      const answer = await spec.run(input, context, signal);
      if (typeof answer === 'string') return { content: fitToolOutput(answer), isError: false };
      return {
        content: fitToolOutput(answer.content),
        isError: false,
        ...(answer.sessionId ? { sessionId: answer.sessionId } : {}),
        ...(answer.subagents ? { subagents: answer.subagents } : {}),
        ...(answer.images?.length ? { images: answer.images } : {}),
        ...(answer.mailDraft ? { mailDraft: answer.mailDraft } : {}),
        ...(answer.visual ? { visual: answer.visual } : {}),
        ...(answer.rateLimit ? { rateLimit: answer.rateLimit } : {}),
        ...(answer.outcome ? { outcome: answer.outcome } : {}),
        ...(answer.quiet ? { quiet: true } : {}),
        ...(answer.modelImages?.length ? { modelImages: answer.modelImages } : {}),
        ...(answer.fix ? { fix: answer.fix } : {}),
      };
    } catch (error) {
      return failureOf(error, context);
    }
  };
  return {
    name: spec.name,
    description: spec.description,
    scope: spec.scope,
    readOnly: spec.readOnly === true,
    notOn: spec.notOn ?? [],
    ownerOnlyOn: spec.ownerOnlyOn ?? null,
    attendedOnly: spec.attendedOnly === true,
    traits,
    permissions,
    traitsFor,
    sharesOutside: spec.sharesOutside === true,
    bind: (context) => {
      const tool: BotEngineTool = {
        name: spec.name,
        description: spec.description,
        inputSchema,
        ...(spec.readOnly ? { readOnly: true } : {}),
        run: async (input, { signal, callId }) => {
          const parsed = spec.input.safeParse(input ?? {});
          if (!parsed.success) {
            return toEngineResult(
              toolError(`Invalid input: ${describeIssues(parsed.error)}`, causeOf('inputInvalid')),
            );
          }
          return settled(
            await call(parsed.data, callId ? { ...context, callId } : context, signal),
            context,
          );
        },
      };
      // What the checks decided on is what runs: the call as normalized (a
      // merge pinned to the head the reviewer saw), never the model's input again.
      const runDecided: DecidedRun<Input> = async (normalized, { signal, callId }) =>
        settled(await call(normalized, callId ? { ...context, callId } : context, signal), context);
      if (placed) return decidedFirst(tool, spec, traitsFor, context, runDecided);
      // Off never reaches here: the toolbox does not offer it.
      const asks = toolDecision(context.permissions, traits, context.permission) === 'ask';
      // An asking tool that would run: an ask rule may still stop the call.
      const reviews =
        !asks && traits.asks && rulesToReview(context.permissions, 'allow').length > 0;
      // Full access raises no card for a call that reaches further: it skips them all.
      const escalates = spec.escalates !== undefined && context.permission !== 'full';
      // A pinned tool goes through the checks under Full access too: they run its call as normalized.
      return asks || reviews || escalates || traits.pinned
        ? decidedFirst(tool, spec, () => traits, context, runDecided)
        : tool;
    },
    ask: async (input, context, because) => {
      const parsed = spec.input.parse(input);
      const normalized = spec.normalize ? await spec.normalize(parsed, context) : parsed;
      return requestCard(
        spec,
        context,
        normalized,
        await subjectOf(spec, normalized, context),
        because,
      );
    },
    runApproved: (input, context, signal) => call(input as z.output<Input>, context, signal),
  };
}

/** Runs a call as the checks decided on it: normalized, unparsed again. */
type DecidedRun<Input extends z.ZodType> = (
  call: z.output<Input>,
  options: Parameters<BotEngineTool['run']>[1],
) => Promise<BotEngineToolResult>;

/**
 * How an asking tool's call is decided, on the call itself, read once and
 * normalized once: where it stands (`traitsOf` the call: the tool's, or for a
 * tool kept apart per place, the place's, which may be Off), then
 * `approvalPlan` says which checks it goes through and in which order
 * (`bot-approval-decision.policy.ts`, the contract), and this runs them. A
 * call that settles as ask becomes a Needs input card and the model is told
 * to end its turn (or to wait when a card is already up). A bad call is the
 * tool's own error, unchanged.
 */
function decidedFirst<Input extends z.ZodType>(
  tool: BotEngineTool,
  spec: BotToolSpec<Input>,
  traitsOf: (call: Record<string, unknown>) => BotToolTraits | null,
  context: BotToolContext,
  runDecided: DecidedRun<Input>,
): BotEngineTool {
  return {
    ...tool,
    run: async (input, options) => {
      const parsed = spec.input.safeParse(input ?? {});
      if (!parsed.success) return tool.run(input, options);
      try {
        const call = spec.normalize ? await spec.normalize(parsed.data, context) : parsed.data;
        const traits = traitsOf(asStoredInput(call));
        if (!traits) {
          return toEngineResult(noPlace(spec.name));
        }
        const decision = toolDecision(context.permissions, traits, context.permission);
        if (decision === 'off') {
          return toEngineResult(toolTurnedOff(traits.name));
        }
        const asks = decision === 'ask';
        const escalates =
          context.permission !== 'full' && Boolean(await spec.escalates?.(call, context));
        const subject = escalates || asks ? await subjectOf(spec, call, context) : undefined;
        const plan = approvalPlan({
          preset: context.permission,
          permissions: context.permissions,
          traits,
          asks,
          escalates,
          granted: asks ? grantFor(context.permissions, traits, subject ?? null) : null,
          reviewers: { rules: Boolean(context.reviewer), auto: Boolean(context.autoReviewer) },
        });
        if (plan.kind === 'escalate') {
          return await askOwner({ ...spec, perCallOnly: true }, context, call, subject ?? null);
        }
        const outcome =
          plan.kind === 'run'
            ? plan
            : await decideApproval(plan, (kind) =>
                reviewOf(kind, plan.rules, spec, context, call, options.signal),
              );
        if (outcome.kind === 'run') {
          const result = await runDecided(call, options);
          if (!outcome.line) return result;
          const lined = {
            ...result,
            data: { ...result.data, [ALLOWED_BY_DATA_KEY]: outcome.line },
          };
          if (raisedCard(result)) CARDED.add(lined);
          return lined;
        }
        const cardSubject = subject === undefined ? await subjectOf(spec, call, context) : subject;
        return await askOwner(spec, context, call, cardSubject, outcome.because);
      } catch (error) {
        return toEngineResult(failureOf(error, context));
      }
    },
  };
}

/**
 * One review of a call, as a verdict the plan reads, each failing closed: a
 * review that throws, or cannot be read, asks, and the card says why. The
 * owner's rules say which rule matched; Auto's reviewer always
 * settles (run or ask), asks for a call too long to read whole, and a turn
 * stopped while it ran neither runs the call nor raises its card.
 */
async function reviewOf<Input extends z.ZodType>(
  kind: BotApprovalReview,
  rules: BotPermissions['rules'],
  spec: BotToolSpec<Input>,
  context: BotToolContext,
  input: z.output<Input>,
  signal: AbortSignal,
): Promise<BotApprovalVerdict> {
  if (kind === 'rules') {
    try {
      const verdict = await (context.reviewer as BotRuleReviewer).review(
        await reviewedCall(spec, context, input),
        rules,
      );
      if (verdict.effect === 'allow') {
        return { effect: 'allow', line: ruleAllowedLine(verdict.rule.text) };
      }
      if (verdict.effect === 'ask')
        return { effect: 'ask', because: causeOf('rulePaused', { rule: verdict.rule.text }) };
      return { effect: 'none' };
    } catch {
      return { effect: 'ask', because: causeOf('rulesUnchecked') };
    }
  }
  let verdict: BotApprovalVerdict;
  try {
    const said = await (context.autoReviewer as BotAutoReviewer).review(
      await reviewedCall(spec, context, input),
      signal,
    );
    verdict =
      said.outcome === 'allow'
        ? { effect: 'allow', line: autoAllowedLine(said) }
        : { effect: 'ask', because: autoLeft(said) };
  } catch (error) {
    // A call the tool would refuse raises no card, as in `summaryOf`.
    if (error instanceof BotToolRefusal) throw error;
    verdict = {
      effect: 'ask',
      because: causeOf(
        error instanceof AutoReviewIncompleteError ? 'autoTooLong' : 'autoUnchecked',
      ),
    };
  }
  signal.throwIfAborted();
  return verdict;
}

/** A call as a reviewer reads it: the tool, its card's line and its input. */
async function reviewedCall<Input extends z.ZodType>(
  spec: BotToolSpec<Input>,
  context: BotToolCallContext,
  input: z.output<Input>,
) {
  const summary = spec.summarize ? await spec.summarize(input, context) : spec.name;
  return { tool: spec.name, summary, input };
}

/** The tool's subject for a call, cut to fit; none when it names none or cannot say. */
async function subjectOf<Input extends z.ZodType>(
  spec: BotToolSpec<Input>,
  input: z.output<Input>,
  context: BotToolCallContext,
): Promise<BotToolSubject | null> {
  try {
    const subject = await spec.subject?.(input, context);
    return subject ? fitSubject(subject) : null;
  } catch {
    return null;
  }
}

/** The results that asked for a card instead of running their call. */
const CARDED = new WeakSet<BotEngineToolResult>();

function carded(content: string, outcome: BotStepOutcome): BotEngineToolResult {
  const result = { content, data: { [STEP_OUTCOME_DATA_KEY]: JSON.stringify(outcome) } };
  CARDED.add(result);
  return result;
}

/**
 * Whether a bound tool's result asked for a card, put up or refused because
 * another waits, by any route (the tool asks, a rule made an allowed call ask,
 * or the fix of a refused call was asked for): nothing was done, and the bot was told to end its turn.
 */
export function raisedCard(result: BotEngineToolResult): boolean {
  return CARDED.has(result);
}

/**
 * The call becomes a card, its input stored as normalized, and the model is
 * told what that means. With another card still waiting none is put up, and the
 * chat says so, as for a question or a form.
 */
async function askOwner<Input extends z.ZodType>(
  spec: BotToolSpec<Input>,
  context: BotToolContext,
  input: z.output<Input>,
  subject: BotToolSubject | null,
  because: BotStepCause | null = null,
): Promise<BotEngineToolResult> {
  const card = await requestCard(spec, context, input, subject, because);
  return card.status === 'requested'
    ? carded(askedForApproval(card.summary), ASKED)
    : carded(waitingForApproval(card.summary), failedBecause(CARD_WAITING));
}

async function requestCard<Input extends z.ZodType>(
  spec: BotToolSpec<Input>,
  context: BotToolContext,
  input: z.output<Input>,
  subject: BotToolSubject | null,
  because: BotStepCause | null,
): Promise<{ status: 'requested' | 'waiting'; summary: string }> {
  const stored = asStoredInput(input);
  const summary = await summaryOf(spec, context, input, stored);
  const outcome = await context.approvals.request({
    organizationId: context.organizationId,
    botId: context.botId,
    turnId: context.turnId,
    tool: spec.name,
    input: stored,
    summary,
    subject,
    sharesOutside: spec.sharesOutside === true,
    perCallOnly: spec.perCallOnly === true,
    because,
  });
  return outcome.status === 'requested'
    ? { status: 'requested', summary }
    : { status: 'waiting', summary: outcome.summary };
}

async function summaryOf<Input extends z.ZodType>(
  spec: BotToolSpec<Input>,
  context: BotToolCallContext,
  input: z.output<Input>,
  stored: Record<string, unknown>,
): Promise<string> {
  try {
    const summary = spec.summarize ? (await spec.summarize(input, context)).trim() : '';
    if (summary) return summary;
  } catch (error) {
    // A call the tool would refuse raises no card: the owner is never asked
    // to approve what cannot run.
    if (error instanceof BotToolRefusal) throw error;
    // Anything else: the card still says what will run, in the tool's own terms.
  }
  return `${spec.name} ${JSON.stringify(stored)}`;
}

/** The validated input as it is stored: plain JSON, no `undefined`. */
function asStoredInput(input: unknown): Record<string, unknown> {
  const json: unknown = JSON.parse(JSON.stringify(input ?? {}));
  return json && typeof json === 'object' && !Array.isArray(json)
    ? (json as Record<string, unknown>)
    : { value: json };
}

function describeIssues(error: z.ZodError): string {
  return error.issues
    .map((issue) => `${issue.path.length ? `${issue.path.join('.')}: ` : ''}${issue.message}`)
    .join('; ');
}

/**
 * A tool's own refusal: nothing was done, and the words say what to ask or
 * fix. Thrown rather than returned, so the call ends as an error (an approved
 * call that refuses ends `failed`, not `approved`).
 */
export class BotToolRefusal extends Error {}

/**
 * An outside write that may have been made: it was sent and no answer said
 * either way. The words say so; unlike a refusal, never that nothing was done.
 */
export class BotToolUnconfirmed extends Error {}

/**
 * A call's result as the engine takes it: the words, and everything the chat
 * or the turn reads apart from them (the session, the children, the images,
 * the draft, the limit) as the call's data. Every path a call ends on, run,
 * refused or failed, goes through here.
 */
export function toEngineResult(
  result: Omit<BotToolResult, 'fix'>,
): Awaited<ReturnType<BotEngineTool['run']>> {
  const {
    sessionId,
    subagents,
    images,
    mailDraft,
    visual,
    rateLimit,
    outcome,
    quiet,
    modelImages,
    ...rest
  } = result;
  const data = {
    ...(sessionId ? { sessionId } : {}),
    ...(subagents ? { [SUBAGENT_DATA_KEY]: JSON.stringify(subagents) } : {}),
    ...(images?.length ? { [SHOWN_IMAGES_DATA_KEY]: JSON.stringify(images) } : {}),
    ...(mailDraft ? { [MAIL_DRAFT_DATA_KEY]: JSON.stringify(mailDraft) } : {}),
    ...(visual ? { [VISUAL_DATA_KEY]: JSON.stringify(visual) } : {}),
    ...(rateLimit ? { [RATE_LIMIT_DATA_KEY]: rateLimitData(rateLimit) } : {}),
    ...(outcome ? { [STEP_OUTCOME_DATA_KEY]: JSON.stringify(outcome) } : {}),
    ...(quiet ? { [QUIET_DATA_KEY]: 'true' } : {}),
  };
  return {
    ...rest,
    ...(Object.keys(data).length > 0 ? { data } : {}),
    ...(modelImages?.length ? { images: modelImages } : {}),
  };
}

/**
 * Asks the owner for the fix a refused call names, once, and puts what the
 * card says after the refusal's own words. A call with no fix, or whose fix
 * raised no card, keeps its words as they are.
 */
export async function withFixAsked(
  { fix, ...result }: BotToolResult,
  requestFix: BotFixRequester | undefined,
): Promise<{ result: Omit<BotToolResult, 'fix'>; asked: boolean }> {
  const asked = fix ? await requestFix?.(fix) : null;
  return asked
    ? { result: { ...result, content: `${result.content}\n\n${asked}` }, asked: true }
    : { result, asked: false };
}

/**
 * A call that ran, as the engine takes it. One refused for want of a fix asks
 * the owner for it at once, so whether they are asked never rests on the
 * model making a second call.
 */
async function settled(ran: BotToolResult, context: BotToolContext): Promise<BotEngineToolResult> {
  const { result, asked } = await withFixAsked(ran, context.requestFix);
  const settledResult = toEngineResult(result);
  if (asked) CARDED.add(settledResult);
  return settledResult;
}

/** A call of a tool the owner turned Off, or of a place they did. */
export const toolTurnedOff = (tool: string) =>
  toolError(
    promptText('core/tools-toolbox.run-approved-content-run-turned-off', { tool }),
    causeOf('toolOff', { tool }),
  );

/** A call that names no place it runs in, of a tool kept apart per place. */
export const noPlace = (tool: string) =>
  toolError(promptText('core/tools-toolbox.no-place', { tool }), causeOf('toolNoPlace'));

/** A failed call: its words, why for the person's chat, and the limit it met when a system was limiting our requests. */
function failureOf(error: unknown, context: BotToolCallContext): BotToolResult {
  const content = describeToolFailure(error, context);
  const rateLimit = upstreamRateLimitOf(error);
  if (rateLimit) return { content, isError: true, rateLimit };
  const cause = causeOfError(error);
  return cause ? toolError(content, cause) : { content, isError: true };
}

/**
 * Errors whose own words in the console would mislead here (they speak of a
 * page the reader has open, a file, a try again), or that it has none for. The
 * modules this one does not import are named by their code; the spec holds each
 * to its error.
 */
const CAUSE_BY_ERROR: Readonly<Record<string, BotStepCause>> = {
  // The Plan's: a move the board outran, and an edit of an older version.
  TASKS_006: causeOf('changedMeanwhile'),
  TASKS_008: causeOf('changedMeanwhile'),
  [BotErrors.DOCUMENT_CONFLICT.code]: causeOf('changedMeanwhile'),
  [BotErrors.MEMORY_CONFLICT.code]: causeOf('changedMeanwhile'),
  [AutomationErrors.VERSION_CONFLICT.code]: causeOf('changedMeanwhile'),
  'GENERIC.VERSION_CONFLICT': causeOf('changedMeanwhile'),
  // A session's host went offline: the console says it of a file.
  SESSIONS_016: causeOf('sessionHostOffline'),
  'GENERIC.NOT_FOUND': causeOf('notFound'),
  'GENERIC.ARGUMENT_INVALID': causeOf('inputInvalid'),
  'GENERIC.ARGUMENT_NOT_PROVIDED': causeOf('inputInvalid'),
  'GENERIC.ARGUMENT_OUT_OF_RANGE': causeOf('inputInvalid'),
  // Said of a send with no answer from its host; one the host refused carries its `upstreamCode`.
  [TelegramErrors.SEND_FAILED.code]: causeOf('sendUnconfirmed'),
  [WhatsappErrors.SEND_FAILED.code]: causeOf('sendUnconfirmed'),
};

/** A cloud follow-up its vendor did not confirm: the code it carries as `upstreamCode` is ours too. */
const CLOUD_FOLLOW_UP_UNCONFIRMED = 'SESSIONS_051';

const saysAnothersWords = (error: AppError): boolean =>
  error.code !== CLOUD_FOLLOW_UP_UNCONFIRMED &&
  Boolean(error.upstreamMessage || error.extensions.upstreamCode);

/**
 * An error as a code, or null when only its own words say it: a tool's
 * refusal, or what a host or a system answered.
 */
function causeOfError(error: unknown): BotStepCause | null {
  if (error instanceof BotToolRefusal) return null;
  if (error instanceof BotToolUnconfirmed) return causeOf('commentUnconfirmed');
  if (error instanceof AppError && saysAnothersWords(error)) return null;
  if (error instanceof AppError || error instanceof ExceptionBase) {
    return CAUSE_BY_ERROR[error.code] ?? causeOf('catalogError', { error: error.code });
  }
  return causeOf('unexpected');
}

/**
 * A failure in words the model can act on: a refusal's words, a system's
 * rate limit as a wait with its time (never the provider's own text, which
 * can name our cloud project), or our catalog's code and title with what
 * the system said, or else our detail.
 */
export function describeToolFailure(
  error: unknown,
  { clock }: Pick<BotToolCallContext, 'clock'>,
): string {
  if (error instanceof BotToolRefusal || error instanceof BotToolUnconfirmed) return error.message;
  const rateLimit = upstreamRateLimitOf(error);
  if (rateLimit && error instanceof AppError) {
    return rateLimitedLine(error.code, rateLimit, clock.now().toDate());
  }
  if (error instanceof AppError) {
    const said = error.upstreamMessage ?? error.detail;
    return `${error.code}: ${error.title}.${said ? ` ${said}` : ''}`;
  }
  if (error instanceof ExceptionBase) return `${error.code}: ${error.message}`;
  return promptText('core/tools-toolbox.describe-tool-failure');
}

/**
 * A GitHub repository as a subject: keyed by the installation and the
 * repository id the tools take, named by its owner/name when it could be read.
 */
export function repositorySubject(
  input: { installation_id: string; github_repo_id: number },
  name: string | null,
): BotToolSubject {
  return {
    kind: 'repository',
    key: `${input.installation_id}:${input.github_repo_id}`,
    label: name ?? `repository ${input.github_repo_id}`,
  };
}

/** What a turn is, for whether a tool kept to the owner's own turns is offered on it. */
export interface BotTurnStanding {
  origin?: BotTurnOrigin;
  lane?: BotTurnLane;
  /** The scopes of the credential the turn was sent with; null for none. */
  credentialScopes: readonly Scope[] | null;
}

/**
 * Whether a tool is offered on a turn as far as `ownerOnlyOn` goes: any turn
 * for a tool not kept to the owner's own, else only a turn of one of its
 * origins, in the owner's lane, sent without a credential.
 */
export function ownersOwnTurn(
  definition: Pick<BotToolDefinition, 'ownerOnlyOn'>,
  turn: BotTurnStanding,
): boolean {
  if (definition.ownerOnlyOn === null) return true;
  return (
    turn.origin !== undefined &&
    definition.ownerOnlyOn.includes(turn.origin) &&
    turn.lane === 'owner' &&
    turn.credentialScopes === null
  );
}
