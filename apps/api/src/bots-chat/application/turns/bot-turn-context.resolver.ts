import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  type BotEffort,
  type BotTurnRequest,
  engineCapabilities,
  runsOnOwnLoop,
} from '@oppenheimer/backend-agents';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { AppError, Clock } from '@oppenheimer/backend-core';
import {
  BOT_MEMORY_LOG_IN_PROMPT_CHARS,
  BOT_MEMORY_PROFILE_IN_PROMPT_CHARS,
  type BotId,
  botModelContextWindow,
  botTakesImages,
  type HostId,
  isChannelOrigin,
  type OrganizationId,
  type UserId,
} from '@oppenheimer/shared';
import { CLAUDE_LEVELS } from '@oppenheimer/shared/agents';
import { oneOf } from '@oppenheimer/shared/json';
import type { TurnCredential } from '../../../bots/application/model-access/turn-credentials.port';
import {
  BOT_DOCUMENT_READER,
  BOT_MEMORY_FACT_READER,
  BOT_SKILL_REPOSITORY,
  PERSON_MEMORY_REPOSITORY,
} from '../../../bots/bots.di-tokens';
import type { BotDocumentReader } from '../../../bots/database/bot-document.repository.port';
import type { BotMemoryFactReader } from '../../../bots/database/bot-memory-fact.repository.port';
import type { BotSkillRepositoryPort } from '../../../bots/database/bot-skill.repository.port';
import type { PersonMemoryRepositoryPort } from '../../../bots/database/person-memory.repository.port';
import { botHomeName } from '../../../bots/domain/home/bot-home.policy';
import type { FlagEvaluatorPort } from '../../../feature-flags/application/flag-evaluator.port';
import { FLAG_EVALUATOR } from '../../../feature-flags/feature-flags.di-tokens';
import {
  BOT_CONVERSATION_SUMMARY_REPOSITORY,
  BOT_HOST_CONVERSATION_REPOSITORY,
  BOT_MESSAGE_REPOSITORY,
  BOT_TURN_REPOSITORY,
  OWNER_HOSTS,
} from '../../bots-chat.di-tokens';
import type { BotConversationSummaryRepositoryPort } from '../../database/bot-conversation-summary.repository.port';
import type { BotHostConversationRepositoryPort } from '../../database/bot-host-conversation.repository.port';
import type { BotMessageRepositoryPort } from '../../database/bot-message.repository.port';
import type { BotTurnRepositoryPort } from '../../database/bot-turn.repository.port';
import {
  ownerInstructionsFor,
  ownerMessagesFor,
} from '../../domain/approvals/bot-auto-review.policy';
import { sendsAsItGoes } from '../../domain/channels/bot-channel-turn.policy';
import { memoryInMind } from '../../domain/memory/bot-memory.policy';
import { BOT_HISTORY_READ_MAX, botHistory } from '../../domain/messages/bot-history.policy';
import { withEarlierImages } from '../../domain/messages/bot-image.policy';
import {
  composeTurnMessage,
  invokedSkill,
  withBuiltInSkills,
} from '../../domain/skills/bot-skill.policy';
import {
  composeBotMemorySeed,
  composeBotSystemPrompt,
  composeBotUserFile,
} from '../../domain/tools/bot-prompt.policy';
import type { BotTurnEntity } from '../../domain/turns/bot-turn.entity';
import { BotTurnBudget } from '../../domain/turns/bot-turn-budget.policy';
import { composeTurnContext, withTurnContext } from '../../domain/turns/bot-turn-context.policy';
import { turnReach } from '../../domain/turns/bot-turn-reach.policy';
import { turnPlace } from '../../domain/turns/bot-turn-runtime.policy';
import type { OwnerHost, OwnerHostsPort } from '../../infrastructure/owner-hosts.port';
import { BotApprovalRequestFactory } from '../approvals/bot-approval-request.factory';
import {
  BotApprovalStartedPolicy,
  type BotTurnShape,
} from '../approvals/bot-approval-started.policy';
import { BotAutoReviewerFactory } from '../approvals/bot-auto-reviewer.factory';
import { BotOwnerPermissionsResolver } from '../approvals/bot-owner-permissions.resolver';
import { BotPermissionsResolver } from '../approvals/bot-permissions.resolver';
import { BotRuleReviewerFactory } from '../approvals/bot-rule-reviewer.factory';
import { BotHeldReplyResolver } from '../channels/bot-held-reply.resolver';
import { BotVoiceReplyResolver } from '../channels/bot-voice-reply.resolver';
import type { BotToolContext } from '../tools/bot-tool.factory';
import { BotToolboxFactory } from '../tools/bot-toolbox.factory';
import { BotModelAccessResolver } from './bot-model-access.resolver';
import { BotOwnerScopeResolver } from './bot-owner-scope.resolver';
import { BotSubagentRunnerFactory } from './bot-subagent-runner.factory';
import { BotTurnChannelPolicy } from './bot-turn-channel.policy';
import { BotTurnHoldPolicy } from './bot-turn-hold.policy';
import { BotTurnOpeningResolver } from './bot-turn-opening.resolver';
import { turnTimeZone } from './bot-turn-time-zone.policy';

/** An engine takes Claude's levels, whatever model it runs. */
const ENGINE_EFFORTS: readonly BotEffort[] = CLAUDE_LEVELS;

/** What a turn is run with, but the abort signal, the scratch directory and the steering its runner owns. */
export type BotTurnContext = Omit<BotTurnRequest, 'signal' | 'scratchDir' | 'steering'>;

/** A turn ready to run, and the credential it runs on, which a refusal for credit reports (`TurnCredentialsPort.spent`). */
export type ResolvedBotTurn = BotTurnShape<BotTurnContext> & { credential: TurnCredential };

/**
 * Everything a turn needs, read when it starts: the bot as it is now (its
 * soul, instructions and memory become the system prompt, the same from turn
 * to turn while they are), the conversation before this turn (its summary,
 * then the newest messages after it that fit the history budget), the
 * credential the turn's provider runs on (a key, or a refreshed sign-in),
 * and this turn's message with its images, its words opened by the moment
 * it runs in: the sender's time, the bot's home host and the owner's hosts,
 * read in the owner's scope, and how full its context was when its last
 * turn ended. A message that opens with `/<name>` runs that skill of the
 * bot's: the skill's body is sent before the words. The bot's own rows are read by the turn's
 * workspace; what the owner can reach is read as the owner, so the bot sees
 * no more than they do. A routine's run or a wake that follows the
 * provider refusing the account reads nothing and ends at once
 * (`bot-provider-hold.policy.ts`).
 */
@Injectable()
export class BotTurnContextResolver {
  constructor(
    private readonly access: BotModelAccessResolver,
    @Inject(BOT_DOCUMENT_READER) private readonly documents: BotDocumentReader,
    @Inject(BOT_MEMORY_FACT_READER) private readonly memory: BotMemoryFactReader,
    @Inject(BOT_SKILL_REPOSITORY) private readonly skills: BotSkillRepositoryPort,
    @Inject(PERSON_MEMORY_REPOSITORY) private readonly people: PersonMemoryRepositoryPort,
    @Inject(BOT_MESSAGE_REPOSITORY) private readonly messages: BotMessageRepositoryPort,
    @Inject(BOT_CONVERSATION_SUMMARY_REPOSITORY)
    private readonly summaries: BotConversationSummaryRepositoryPort,
    private readonly owners: BotOwnerScopeResolver,
    @Inject(OWNER_HOSTS) private readonly hosts: OwnerHostsPort,
    @Inject(BOT_TURN_REPOSITORY) private readonly turns: BotTurnRepositoryPort,
    private readonly channels: BotTurnChannelPolicy,
    private readonly toolbox: BotToolboxFactory,
    private readonly approvals: BotApprovalRequestFactory,
    private readonly permissions: BotOwnerPermissionsResolver,
    private readonly opening: BotTurnOpeningResolver,
    private readonly subagents: BotSubagentRunnerFactory,
    private readonly settings: BotPermissionsResolver,
    private readonly reviewers: BotRuleReviewerFactory,
    private readonly autoReviewers: BotAutoReviewerFactory,
    private readonly approvalStarted: BotApprovalStartedPolicy,
    private readonly hold: BotTurnHoldPolicy,
    private readonly voiceReplies: BotVoiceReplyResolver,
    private readonly held: BotHeldReplyResolver,
    @Inject(BOT_HOST_CONVERSATION_REPOSITORY)
    private readonly hostConversations: BotHostConversationRepositoryPort,
    @Inject(FLAG_EVALUATOR) private readonly flags: FlagEvaluatorPort,
    private readonly clock: Clock,
  ) {}

  private readonly logger = new Logger(BotTurnContextResolver.name);

  async resolve(turn: BotTurnEntity, now: Date): Promise<ResolvedBotTurn | null> {
    if (!(await this.channels.answerable(turn))) return null;
    if (await this.hold.held(turn, now)) return null;
    const { prompt, images, command, message } = await this.opening.resolve(turn);
    const credentialRead = this.access.credential(turn.organizationId, turn.provider, now);
    // Awaited after the bot: with neither there, the turn fails for the bot that is gone.
    credentialRead.catch(() => undefined);
    const bot = await this.access.bot(turn.organizationId, turn.botId);
    const credential = await credentialRead;
    const [owner, summarized] = await Promise.all([
      this.owners.resolve(turn.organizationId, bot.createdByUserId),
      // The summary covers the console chat; a channel's conversation is read without one.
      turn.inConsole ? this.summaries.findForBot(turn.organizationId, bot.id) : null,
    ]);
    const reach = turnReach(turn);
    // In its home the bot has Claude Code's own tools and ours, through the
    // runner (`runner mcp`), less those whose work the home keeps as files; a
    // guest's turn runs on the host with none. A run on the owner's host acts
    // as the owner: one who can no longer act leaves none.
    const place =
      owner === null ? 'api' : turnPlace(bot.runtime, turn.provider, reach, images.length);
    const onHost = place === 'home';
    const summary = summarized?.isSome() ? summarized.unwrap() : null;
    const [documents, facts, skills, earlier, hosts, reported, permissions, about, timeZone] =
      await Promise.all([
        this.documents.findAllForTurn(turn.organizationId, bot.id),
        this.memory.findAllForTurn(turn.organizationId, bot.id),
        this.skills.findAllForTurn(turn.organizationId, bot.id),
        this.messages.findHistory(
          turn.organizationId,
          turn.conversationId,
          turn.id,
          summary?.coversThroughMessageId ?? null,
          BOT_HISTORY_READ_MAX,
          reach.history === 'contacts',
        ),
        this.hostsOf(owner, turn.id),
        this.turns.findLastContext(turn.organizationId, bot.id),
        this.settings.forBot(turn.organizationId, bot.id),
        this.aboutOf(turn.organizationId, bot.createdByUserId),
        turnTimeZone(this.turns, turn, bot.createdByUserId),
      ]);
    const lastContext = reported.isSome() ? reported.unwrap() : null;
    // A skill the person ran as a command is used now: what the curator reads as unused.
    const ran = reach.skills && command ? invokedSkill(command, skills) : null;
    if (ran)
      await this.skills.markUsed(turn.organizationId, bot.id, ran.name, this.clock.now().toDate());
    const voiceReplyMaxChars = await this.voiceReplies.maxChars(turn, {
      preset: bot.permission,
      permissions,
    });
    const { keyId: _keyId, ...access } = credential;
    const model = {
      provider: turn.provider,
      ...access,
      model: turn.model,
      effort: oneOf(ENGINE_EFFORTS, turn.effort),
      // A turn on a host runs as Claude Code there, whatever the workspace's loop.
      engine:
        place === 'api'
          ? this.flags.valueOf('bot_engine', { organizationId: turn.organizationId })
          : ('sdk' as const),
    };
    // An owner who can no longer act leaves the bot nothing to act through.
    let tools: BotTurnContext['tools'] = [];
    if (owner && reach.tools) {
      const held = () => this.permissions.heldScopes(owner);
      const context: BotToolContext = {
        owner,
        organizationId: turn.organizationId,
        botId: bot.id,
        conversationId: turn.conversationId,
        turnId: turn.id,
        homeHostId: bot.homeHostId,
        timeZone: timeZone ?? 'UTC',
        permission: bot.permission,
        budget: new BotTurnBudget(),
        clock: this.clock,
        credentialScopes: turn.credentialScopes,
        origin: turn.origin,
        lane: turn.lane,
        onHost,
        ranCommand: command?.name ?? null,
        seesImages: botTakesImages(turn.provider),
        approvals: this.approvals,
        permissions,
        // The owner's rules are read on the turn's own model, only when there are some.
        ...(permissions.rules.length > 0 && {
          reviewer: this.reviewers.create(model, {
            organizationId: turn.organizationId,
            botId: bot.id,
          }),
        }),
        // Auto: the reviewer reads the owner's own words, never the bot's.
        ...(bot.permission === 'auto' && {
          autoReviewer: this.autoReviewers.create(
            model,
            { organizationId: turn.organizationId, botId: bot.id },
            {
              instructions: ownerInstructionsFor(
                documents.find((document) => document.name === 'instructions'),
                bot.createdByUserId,
              ),
              ownerMessages: ownerMessagesFor(turn, earlier, message),
            },
          ),
        }),
      };
      // A child runs on the turn's model and key, with the turn's read-only
      // tools and its budget: it reaches no further than the bot does.
      const childTools = this.toolbox.readOnlyTools(context, turn.credentialScopes, held);
      const subagents = this.subagents.create(model, bot.name, childTools, {
        botId: bot.id,
        turnId: turn.id,
      });
      tools = this.toolbox.tools({ ...context, subagents }, turn.credentialScopes, held);
    }
    // The history tells the bot to look at an earlier image again only on a
    // turn that can: offered the tool, on a model that reads images.
    const viewsImages =
      botTakesImages(turn.provider) && tools.some((tool) => tool.name === 'view_image');
    const inMind = memoryInMind(facts, {
      profileChars: BOT_MEMORY_PROFILE_IN_PROMPT_CHARS,
      logChars: BOT_MEMORY_LOG_IN_PROMPT_CHARS,
    });
    const documentText = (name: string) =>
      documents.find((document) => document.name === name)?.content ?? '';
    const request: BotTurnContext = {
      ...model,
      // Each conversation names itself to the provider's prompt cache; the
      // console chat's id is the bot's.
      cacheKey: turn.conversationId,
      systemPrompt: composeBotSystemPrompt({
        name: bot.name,
        description: bot.description,
        soul: documentText('soul'),
        instructions: documentText('instructions'),
        facts: reach.ownerMemory ? inMind.own : [],
        personFacts: reach.ownerMemory ? inMind.person : [],
        personAbout: reach.ownerMemory ? about : undefined,
        engineCapabilities: reach.tools
          ? engineCapabilities(turn.provider, runsOnOwnLoop(model) ? 'own' : 'sdk')
          : [],
        tools:
          owner && reach.tools
            ? this.toolbox.catalog(turn.credentialScopes, {
                preset: bot.permission,
                permissions,
                origin: turn.origin,
                lane: turn.lane,
                onHost,
              })
            : [],
        skills: reach.skills ? skills : [],
        onHost,
      }),
      history: botHistory(
        earlier.map((past) => withEarlierImages(past, viewsImages)),
        summary?.content ?? null,
      ),
      message: withTurnContext(
        composeTurnContext({
          now,
          timeZone,
          homeHost: hosts?.find((host) => host.id === bot.homeHostId) ?? null,
          hosts,
          lastContext,
          memory: reach.ownerMemory ? { log: inMind.log, toRecall: inMind.toRecall } : undefined,
          contact: reach.contact,
          voiceReplyMaxChars,
          channel: isChannelOrigin(turn.origin) ? turn.origin : null,
          asItGoes: sendsAsItGoes(turn),
          heldReply: await this.held.before(turn),
        }),
        composeTurnMessage(
          reach.skills ? command : null,
          withBuiltInSkills(reach.skills ? skills : []),
          prompt,
        ),
      ),
      images,
      tools,
      ...(!reach.tools && { engineTools: false }),
      // No step limit: the turn runs until the model answers, compacting
      // against the catalog's window for its model, else the one its last
      // turn reported.
      contextWindow:
        botModelContextWindow(turn.provider, turn.model) ?? lastContext?.window ?? null,
      ...(place !== 'api' && {
        host: await this.hostTurn(turn, bot.id, bot.homeHostId, place === 'guest'),
      }),
    };
    if (request.host?.hostId && onHost) {
      // Its home is where its documents and memory live: the manual is the
      // prompt as rendered for the host, and a new home starts from the record.
      request.host.files = {
        bot: { id: bot.id, name: bot.name, workspaceId: turn.organizationId },
        manual: request.systemPrompt,
        userFile: reach.ownerMemory ? composeBotUserFile(about, inMind.person) : '',
        seed: {
          soul: documentText('soul'),
          instructions: documentText('instructions'),
          memory: composeBotMemorySeed(reach.ownerMemory ? inMind.own : []),
        },
        turnId: turn.id,
      };
    }
    const shape = await this.approvalStarted.shape(message, request);
    return shape && { ...shape, credential };
  }

  /**
   * Where a turn on the bot's home host runs: its folder there (a guest's
   * runs beside it, never in it), and the Claude Code conversation this chat
   * continues on that host, kept as the run reports it. None is chosen when
   * the bot has no home host; the engine fails the turn saying so.
   *
   * A guest resumes nothing and keeps nothing: Claude Code resumes a
   * conversation by id from any folder, and a chat that was the owner's keeps
   * its id once allowed as a contact, so a stored conversation would hand the
   * contact the owner's transcript. Each guest turn starts from the history
   * the turn carries, as it did in the API.
   */
  private async hostTurn(
    turn: BotTurnEntity,
    botId: BotId,
    hostId: HostId | null,
    guest: boolean,
  ): Promise<NonNullable<BotTurnContext['host']>> {
    const home = botHomeName(botId);
    const as = guest ? { guest: true } : {};
    if (!hostId || guest) return { hostId, home, ...as, remember: async () => {} };
    const chat = {
      organizationId: turn.organizationId,
      botId,
      conversationId: turn.conversationId,
      hostId,
    };
    const found = await this.hostConversations.find(chat);
    return {
      hostId,
      home,
      ...as,
      ...(found.isSome() ? { conversation: found.unwrap() } : {}),
      remember: (claudeConversationId) =>
        this.hostConversations.remember(chat, claudeConversationId),
    };
  }

  /**
   * What the bot's owner wrote about themselves in Settings → Memory, or
   * nothing: a bot with no owner has nobody to read about.
   */
  private async aboutOf(organizationId: OrganizationId, ownerId: UserId | null): Promise<string> {
    if (!ownerId) return '';
    return (await this.people.find(organizationId, ownerId)).about;
  }

  /**
   * The owner's hosts, or null when the hosts module refuses to say: the
   * turn still runs, and the turn context says the hosts are unknown rather than
   * that there are none. Anything else the read throws is a fault, and
   * fails the turn like any other.
   */
  private async hostsOf(owner: AccessScope | null, turnId: string): Promise<OwnerHost[] | null> {
    if (!owner) return null;
    try {
      return await this.hosts.hostsOf(owner);
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      this.logger.warn({
        message: 'A bot turn could not read its hosts',
        turnId,
        code: error.code,
      });
      return null;
    }
  }
}
