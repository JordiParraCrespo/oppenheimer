import { Inject, Injectable, Logger } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { Clock } from '@oppenheimer/backend-core';
import type { BotId, OrganizationId } from '@oppenheimer/shared';
import type { BotSkillEntity } from '../../../bots/domain/skills/bot-skill.entity';
import { FindBotSkillsQuery } from '../../../bots/queries/find-bot-skills/find-bot-skills.query';
import {
  BOT_MESSAGE_REPOSITORY,
  BOT_TURN_REPOSITORY,
  BOT_USAGE_REPOSITORY,
} from '../../bots-chat.di-tokens';
import type { BotMessageRepositoryPort } from '../../database/bot-message.repository.port';
import type { BotTurnRepositoryPort } from '../../database/bot-turn.repository.port';
import type { BotUsageRepositoryPort } from '../../database/bot-usage.repository.port';
import { toolDecision } from '../../domain/approvals/bot-tool-permission.policy';
import { BOT_BUILT_IN_SKILLS } from '../../domain/skills/bot-skill.policy';
import {
  BOT_SKILL_REVIEW_READ_MAX,
  BOT_SKILL_REVIEWER_PROMPT,
  composeSkillReviewRequest,
  readSkillReview,
  type SkillReviewPlan,
  shouldReviewSkills,
  skillsUsed,
} from '../../domain/skills/bot-skill-review.policy';
import { BOT_COMPLETION_TIME_LIMIT_MS } from '../../domain/turns/bot-turn.entity';
import { BotPermissionsResolver } from '../approvals/bot-permissions.resolver';
import { BotCompletionResolver } from '../turns/bot-completion.resolver';
import { BotModelAccessResolver } from '../turns/bot-model-access.resolver';
import { BotOwnerScopeResolver } from '../turns/bot-owner-scope.resolver';

/** What a review answered, and who to write it as. */
export interface SkillReview {
  plan: SkillReviewPlan;
  owner: AccessScope;
}

/**
 * What a turn's skill review says to change: the bot (still learning on its
 * own), the turn, its owner (whose scope the skills are read and written
 * in), what its owner allows of save_skill and patch_skill (and the request
 * says), the bot's skills, the conversation the turn was in and when the
 * bot's last review ran; then, when `shouldReviewSkills`
 * finds the turn worth it, one tool-less call of the bot's own model, read
 * by `readSkillReview`. Null when there is nothing to do, or nothing of the
 * answer to use. A model that fails throws, and the queue retries.
 */
@Injectable()
export class BotSkillReviewResolver {
  private readonly logger = new Logger(BotSkillReviewResolver.name);

  constructor(
    private readonly access: BotModelAccessResolver,
    private readonly completions: BotCompletionResolver,
    private readonly owners: BotOwnerScopeResolver,
    private readonly settings: BotPermissionsResolver,
    private readonly queryBus: QueryBus,
    @Inject(BOT_TURN_REPOSITORY) private readonly turns: BotTurnRepositoryPort,
    @Inject(BOT_MESSAGE_REPOSITORY) private readonly messages: BotMessageRepositoryPort,
    @Inject(BOT_USAGE_REPOSITORY) private readonly usage: BotUsageRepositoryPort,
    private readonly clock: Clock,
  ) {}

  async review(
    organizationId: OrganizationId,
    botId: BotId,
    turnId: string,
  ): Promise<SkillReview | null> {
    const bot = await this.access.findBot(organizationId, botId);
    if (!bot?.learnAutomatically) return null;
    const found = await this.turns.findForRun(turnId);
    const turn = found.isSome() ? found.unwrap() : null;
    if (!turn || turn.botId !== botId || turn.organizationId !== organizationId) return null;
    const allowed = await this.allowedTools(organizationId, botId, bot.permission);
    if (allowed.size === 0) return null;
    const owner = await this.owners.resolve(organizationId, bot.createdByUserId);
    if (!owner) return null;
    const [skills, messages, lastReviewAt] = await Promise.all([
      this.skills(owner, botId),
      this.messages.findConversation(owner, turn.conversationId, BOT_SKILL_REVIEW_READ_MAX),
      this.usage.lastCallAt(organizationId, botId, 'skill_review'),
    ]);
    const names = skills.map((skill) => skill.name);
    const now = this.clock.now().toDate();
    if (!shouldReviewSkills(messages, turnId, names, lastReviewAt, now)) return null;
    const target = await this.access.ownModel(organizationId, botId, now);
    if (!target) return null;
    const answer = await this.completions.complete(
      {
        ...target,
        systemPrompt: BOT_SKILL_REVIEWER_PROMPT,
        message: composeSkillReviewRequest({
          // An archived skill is not one to fix; its name stays taken (`skillReviewChange`).
          skills: skills.filter((skill) => !skill.archived),
          builtIns: BOT_BUILT_IN_SKILLS.map((skill) => skill.name),
          used: skillsUsed(messages, names),
          allowed: { save: allowed.has('save_skill'), patch: allowed.has('patch_skill') },
          messages,
        }),
        signal: AbortSignal.timeout(BOT_COMPLETION_TIME_LIMIT_MS),
      },
      { organizationId, botId, purpose: 'skill_review' },
    );
    const plan = readSkillReview(answer);
    if (!plan) return null;
    const tool = plan.action === 'save' ? 'save_skill' : 'patch_skill';
    if (!allowed.has(tool)) {
      this.logger.log({
        message: 'A skill review answered a tool its owner holds back',
        botId,
        tool,
      });
      return null;
    }
    return { plan, owner };
  }

  /** Every skill of the bot's, read as its owner. */
  skills(owner: AccessScope, botId: BotId): Promise<BotSkillEntity[]> {
    return this.queryBus.execute<FindBotSkillsQuery, BotSkillEntity[]>(
      new FindBotSkillsQuery({ scope: owner, botId }),
    );
  }

  /**
   * The skill tools the owner lets the bot call without asking: what the
   * review may do in their place. A tool set to ask or off is one the owner
   * wants to see used, so the review leaves it to the bot's turns.
   */
  private async allowedTools(
    organizationId: OrganizationId,
    botId: BotId,
    preset: Parameters<typeof toolDecision>[2],
  ): Promise<Set<'save_skill' | 'patch_skill'>> {
    const permissions = await this.settings.forBot(organizationId, botId);
    const tools = ['save_skill', 'patch_skill'] as const;
    return new Set(
      tools.filter(
        (name) =>
          toolDecision(permissions, { name, asks: false, perCallOnly: false }, preset) === 'allow',
      ),
    );
  }
}
