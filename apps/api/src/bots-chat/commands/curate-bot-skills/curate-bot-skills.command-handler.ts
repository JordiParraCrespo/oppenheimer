import { Logger } from '@nestjs/common';
import { CommandBus, CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { BotCompletionError } from '@oppenheimer/backend-agents';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { AppError, Clock } from '@oppenheimer/backend-core';
import { ArgumentInvalidException, VersionConflictException } from '@oppenheimer/backend-ddd';
import type { BotId, OrganizationId } from '@oppenheimer/shared';
import { UpdateBotSkillCommand } from '../../../bots/commands/update-bot-skill/update-bot-skill.command';
import type { BotSkillChange, BotSkillEntity } from '../../../bots/domain/skills/bot-skill.entity';
import {
  BotSkillCurationResolver,
  type SkillCuration,
} from '../../application/skills/bot-skill-curation.resolver';
import { skillCurationWriteRefusedLog } from '../../application/skills/bot-skill-curation-log.factory';
import { mergedUsedAt } from '../../domain/skills/bot-skill-curation.policy';
import { isFinalRefusal } from '../../domain/skills/bot-skill-review.policy';
import { CurateBotSkillsCommand } from './curate-bot-skills.command';

/**
 * A bot's skill curation: what `BotSkillCurationResolver` says, written as
 * the bot through the skill commands, each only over the skill as it was read
 * (`expected`: its body, still the bot's, still unpinned), so a person's
 * edit or pin since is never written over. The kept skill takes the latest
 * use of what merged into it, so it is not archived as unused next.
 * Unused skills are archived; each merge writes the kept skill's new words,
 * then archives the ones merged into it, and archives nothing when the kept
 * skill could not be written. Nothing is deleted. A write refused is logged
 * and skipped; the next day's curation reads the skills afresh.
 */
@CommandHandler(CurateBotSkillsCommand)
export class CurateBotSkillsCommandHandler
  implements ICommandHandler<CurateBotSkillsCommand, void>
{
  private readonly logger = new Logger(CurateBotSkillsCommandHandler.name);

  constructor(
    private readonly curator: BotSkillCurationResolver,
    private readonly commandBus: CommandBus,
    private readonly clock: Clock,
  ) {}

  async execute({ organizationId, botId }: CurateBotSkillsCommand): Promise<void> {
    // Before the read: a use the read did not see is at or after it.
    const readAt = this.clock.now().toDate();
    const curation = await this.curated(organizationId, botId, readAt);
    if (!curation) return;
    const byName = new Map(curation.skills.map((skill) => [skill.name, skill]));
    let archived = 0;
    for (const skill of curation.unused) {
      // Only if still unused: a turn may use it while the merges are asked for.
      if (await this.write(curation.owner, skill, { archived: true }, readAt)) archived += 1;
    }
    let merged = 0;
    for (const merge of curation.merges) {
      const into = byName.get(merge.into);
      if (!into) continue;
      const set = [into, ...merge.from.flatMap((name) => byName.get(name) ?? [])];
      const usedAt = mergedUsedAt(set) ?? undefined;
      const kept = { description: merge.description, body: merge.body, usedAt };
      if (!(await this.write(curation.owner, into, kept))) continue;
      for (const name of merge.from) {
        const from = byName.get(name);
        if (from && (await this.write(curation.owner, from, { archived: true }))) merged += 1;
      }
    }
    this.logger.log({ message: "A bot's skills were curated", botId, archived, merged });
  }

  /** The change, as the bot, only while the skill holds what was read; whether it was made. */
  private async write(
    owner: AccessScope,
    skill: BotSkillEntity,
    change: BotSkillChange,
    unusedSince?: Date,
  ): Promise<boolean> {
    try {
      await this.commandBus.execute(
        new UpdateBotSkillCommand({
          scope: owner,
          botId: skill.botId,
          skillId: skill.id,
          change,
          author: 'bot',
          expected: { body: skill.body, source: 'bot', pinned: false, unusedSince },
        }),
      );
      return true;
    } catch (error) {
      // A pin since (the entity refuses to archive a pinned skill), or a change since.
      const refused =
        error instanceof AppError ||
        error instanceof ArgumentInvalidException ||
        error instanceof VersionConflictException;
      if (!refused) throw error;
      this.logger.log(skillCurationWriteRefusedLog({ botId: skill.botId, skillId: skill.id }));
      return false;
    }
  }

  /** What to change; null, and no retry, for a refusal no retry gets past. */
  private async curated(
    organizationId: OrganizationId,
    botId: BotId,
    now: Date,
  ): Promise<SkillCuration | null> {
    try {
      return await this.curator.curate(organizationId, botId, now);
    } catch (error) {
      if (!(error instanceof BotCompletionError) || !isFinalRefusal(error.failure)) throw error;
      this.logger.warn({ message: 'A skill curation was refused', botId, failure: error.failure });
      return null;
    }
  }
}
