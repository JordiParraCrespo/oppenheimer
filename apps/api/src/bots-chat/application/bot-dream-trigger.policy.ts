import { Inject, Injectable, Logger } from '@nestjs/common';
import { BOT_DREAM_INTERVAL_MS } from '@oppenheimer/shared';
import { BOT_REPOSITORY, BOT_SKILL_REPOSITORY } from '../../bots/bots.di-tokens';
import type { BotRepositoryPort } from '../../bots/database/bot.repository.port';
import type { BotSkillRepositoryPort } from '../../bots/database/bot-skill.repository.port';
import { BOT_MEMORY_DREAM_REPOSITORY, BOT_SKILL_CURATIONS } from '../bots-chat.di-tokens';
import type { BotMemoryDreamRepositoryPort } from '../database/bot-memory-dream.repository.port';
import { shouldDream } from '../domain/bot-dream.policy';
import {
  BOT_SKILL_CURATE_DELAY_MS,
  BOT_SKILL_CURATE_INTERVAL_MS,
  curationCandidates,
} from '../domain/bot-skill-curation.policy';
import type { BotTurnEntity } from '../domain/bot-turn.entity';
import type { BotSkillCurationsPort } from '../infrastructure/bot-skill-curations.port';

/**
 * After a turn ends: whether the bot has written enough to its memory since its
 * last dream to dream again, and if so a job that does; and whether its skills
 * are due their curation, the dream's second half. The job decides again
 * on what it reads, so a job staged twice dreams once. The turn has ended when
 * this runs, so a failure here is logged and nothing more: the next turn's end
 * asks again.
 */
@Injectable()
export class BotDreamTriggerPolicy {
  private readonly logger = new Logger(BotDreamTriggerPolicy.name);

  constructor(
    @Inject(BOT_REPOSITORY) private readonly bots: BotRepositoryPort,
    @Inject(BOT_MEMORY_DREAM_REPOSITORY) private readonly dreams: BotMemoryDreamRepositoryPort,
    @Inject(BOT_SKILL_REPOSITORY) private readonly skills: BotSkillRepositoryPort,
    @Inject(BOT_SKILL_CURATIONS) private readonly curations: BotSkillCurationsPort,
  ) {}

  /** Whether a dream was staged; the skill curation, its second half, is asked about either way. */
  async afterTurn(turn: BotTurnEntity, correlationId: string | null): Promise<boolean> {
    try {
      const bot = await this.bots.findForTurn(turn.organizationId, turn.botId);
      if (bot.isNone()) return false;
      await this.curateSkills(turn, bot.unwrap().learnAutomatically, correlationId).catch(
        (error: unknown) =>
          this.logger.warn({
            message: 'Could not decide whether a bot’s skills are due their curation',
            turnId: turn.id,
            error: error instanceof Error ? error.message : String(error),
          }),
      );
      const weight = await this.dreams.weigh(turn.organizationId, turn.botId);
      if (!shouldDream({ ...weight, learns: bot.unwrap().learnAutomatically }, new Date())) {
        return false;
      }
      return await this.dreams.stageDream(
        turn.organizationId,
        turn.botId,
        BOT_DREAM_INTERVAL_MS,
        correlationId,
      );
    } catch (error) {
      this.logger.warn({
        message: 'Could not decide whether a bot should dream',
        turnId: turn.id,
        error: error instanceof Error ? error.message : String(error),
      });
      return false;
    }
  }

  /**
   * The dream's second half: once a day at most, and only for a bot that
   * learns on its own and keeps a skill of its own the person has not pinned,
   * a curation of its skills, staged to run once the bot has been idle a while
   * (`BOT_SKILL_CURATE_DELAY_MS`). The day is claimed on the bot first
   * (`claimSkillCuration`): a staging that then fails loses that day's run,
   * never runs it twice.
   */
  private async curateSkills(
    turn: BotTurnEntity,
    learns: boolean,
    correlationId: string | null,
  ): Promise<void> {
    if (!learns) return;
    const skills = await this.skills.findAllForTurn(turn.organizationId, turn.botId);
    if (curationCandidates(skills).length === 0) return;
    const { organizationId, botId } = turn;
    if (
      !(await this.bots.claimSkillCuration(organizationId, botId, BOT_SKILL_CURATE_INTERVAL_MS))
    ) {
      return;
    }
    const at = new Date(Date.now() + BOT_SKILL_CURATE_DELAY_MS);
    await this.curations.stage({ organizationId, botId }, at, correlationId);
  }
}
