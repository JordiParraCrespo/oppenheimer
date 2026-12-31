import { Injectable, Logger } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import type { AccessScope } from '@oppenheimer/backend-authz';
import type { BotId, OrganizationId } from '@oppenheimer/shared';
import type { BotSkillEntity } from '../../../bots/domain/skills/bot-skill.entity';
import { FindBotSkillsQuery } from '../../../bots/queries/find-bot-skills/find-bot-skills.query';
import { toolDecision } from '../../domain/approvals/bot-tool-permission.policy';
import {
  BOT_SKILL_CURATOR_PROMPT,
  type CurationMerge,
  composeCurationRequest,
  curationCandidates,
  mergeable,
  readCuration,
  unusedSkills,
} from '../../domain/skills/bot-skill-curation.policy';
import { BOT_COMPLETION_TIME_LIMIT_MS } from '../../domain/turns/bot-turn.entity';
import { BotPermissionsResolver } from '../approvals/bot-permissions.resolver';
import { BotCompletionResolver } from '../turns/bot-completion.resolver';
import { BotModelAccessResolver } from '../turns/bot-model-access.resolver';
import { BotOwnerScopeResolver } from '../turns/bot-owner-scope.resolver';

/** What a curation would change, and who to write it as. */
export interface SkillCuration {
  owner: AccessScope;
  /** Every skill of the bot's as read, archived ones included. */
  skills: BotSkillEntity[];
  /** The bot's own skills unused for a month: archived. */
  unused: BotSkillEntity[];
  /** What the model said to merge, held to the rules (`readCuration`). */
  merges: CurationMerge[];
}

/**
 * What a bot's skill curation would change: the bot (still learning on its
 * own, and allowed patch_skill without asking: the curator changes skills
 * the way a fix does), its owner, its skills; the bot's own unpinned ones
 * unused for a month, archived by rule; and, when two or more of the rest
 * remain, one tool-less call of the bot's own model for the ones that say
 * the same thing. Null when there is nothing to do. A model that fails
 * throws, and the queue retries.
 */
@Injectable()
export class BotSkillCurationResolver {
  private readonly logger = new Logger(BotSkillCurationResolver.name);

  constructor(
    private readonly access: BotModelAccessResolver,
    private readonly completions: BotCompletionResolver,
    private readonly owners: BotOwnerScopeResolver,
    private readonly settings: BotPermissionsResolver,
    private readonly queryBus: QueryBus,
  ) {}

  async curate(
    organizationId: OrganizationId,
    botId: BotId,
    now: Date,
  ): Promise<SkillCuration | null> {
    const bot = await this.access.findBot(organizationId, botId);
    if (!bot?.learnAutomatically) return null;
    const permissions = await this.settings.forBot(organizationId, botId);
    const patch = { name: 'patch_skill', asks: false, perCallOnly: false };
    if (toolDecision(permissions, patch, bot.permission) !== 'allow') return null;
    const owner = await this.owners.resolve(organizationId, bot.createdByUserId);
    if (!owner) return null;
    const skills = await this.skills(owner, botId);
    const candidates = curationCandidates(skills);
    const unused = unusedSkills(candidates, now);
    const kept = candidates.filter((skill) => !unused.includes(skill));
    const whole = mergeable(kept);
    const merges =
      whole.length >= 2 ? await this.merges(organizationId, botId, skills, unused, whole, now) : [];
    if (unused.length === 0 && merges.length === 0) return null;
    return { owner, skills, unused, merges };
  }

  /** Every skill of the bot's, read as its owner. */
  skills(owner: AccessScope, botId: BotId): Promise<BotSkillEntity[]> {
    return this.queryBus.execute<FindBotSkillsQuery, BotSkillEntity[]>(
      new FindBotSkillsQuery({ scope: owner, botId }),
    );
  }

  private async merges(
    organizationId: OrganizationId,
    botId: BotId,
    skills: readonly BotSkillEntity[],
    unused: readonly BotSkillEntity[],
    whole: ReturnType<typeof mergeable>,
    now: Date,
  ): Promise<CurationMerge[]> {
    const target = await this.access.ownModel(organizationId, botId, now);
    if (!target) return [];
    const answer = await this.completions.complete(
      {
        ...target,
        systemPrompt: BOT_SKILL_CURATOR_PROMPT,
        // Skills archived just now as unused are no longer the bot's to merge or keep.
        message: composeCurationRequest(
          skills.filter((skill) => !unused.includes(skill)),
          whole,
        ),
        signal: AbortSignal.timeout(BOT_COMPLETION_TIME_LIMIT_MS),
      },
      { organizationId, botId, purpose: 'skill_curation' },
    );
    const merges = readCuration(answer, whole);
    if (merges.length === 0) this.logger.log({ message: 'A skill curation merged nothing', botId });
    return merges;
  }
}
