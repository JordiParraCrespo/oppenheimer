import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { AppError } from '@oppenheimer/backend-core';
import type { AggregateID } from '@oppenheimer/backend-ddd';
import { BOT_SKILLS_MAX } from '@oppenheimer/shared';
import { BotLookupResolver } from '../../application/bot-lookup.resolver';
import { SkillInstallResolver } from '../../application/skill-install.resolver';
import { BOT_SKILL_REPOSITORY } from '../../bots.di-tokens';
import type { BotSkillRepositoryPort } from '../../database/bot-skill.repository.port';
import { userActor } from '../../domain/bot.types';
import { BotSkillEntity } from '../../domain/bot-skill.entity';
import { BotErrors } from '../../domain/bots.errors';
import { InstallBotSkillCommand } from './install-bot-skill.command';

/**
 * A skill written elsewhere, installed into the bot as the person's: read
 * again at the revision the preview showed and scanned again, so what is
 * installed is what was reviewed; refused when the scan needs Install anyway
 * and the person did not choose it.
 */
@CommandHandler(InstallBotSkillCommand)
export class InstallBotSkillCommandHandler
  implements ICommandHandler<InstallBotSkillCommand, AggregateID>
{
  constructor(
    private readonly lookup: BotLookupResolver,
    private readonly install: SkillInstallResolver,
    @Inject(BOT_SKILL_REPOSITORY) private readonly skills: BotSkillRepositoryPort,
  ) {}

  async execute(command: InstallBotSkillCommand): Promise<AggregateID> {
    const { scope } = command;
    const bot = await this.lookup.bot(scope, command.botId);
    const read = await this.install.read(command.source, command.revision);
    if (read.needsAcceptance && command.acceptFindings !== true) {
      throw new AppError(BotErrors.SKILL_FINDINGS_NOT_ACCEPTED, {
        detail: `The scan's verdict is ${read.verdict} on a ${read.trust} source; install it anyway to go on`,
      });
    }
    const pkg = read.package;
    const skill = BotSkillEntity.createNew({
      organizationId: bot.organizationId,
      botId: bot.id,
      name: command.name ?? pkg.name,
      description: command.description ?? pkg.description,
      body: pkg.body,
      userInvocable: command.userInvocable ?? pkg.userInvocable,
      modelInvocable: command.modelInvocable ?? pkg.modelInvocable,
      actor: userActor(scope.userId),
    });
    const now = new Date();
    const outcome = await this.skills.insertInstalled(
      skill,
      {
        locator: read.locator,
        contentHash: pkg.contentHash,
        trust: read.trust,
        verdict: read.verdict,
        findings: read.findings,
        installedById: scope.userId,
        acceptedById: read.needsAcceptance ? scope.userId : null,
        installedAt: now,
        updatedAt: now,
        checkedAt: null,
        latestRevision: null,
      },
      pkg.files,
      BOT_SKILLS_MAX,
    );
    if (outcome === 'full') {
      throw new AppError(BotErrors.SKILLS_FULL, {
        detail: `A bot keeps at most ${BOT_SKILLS_MAX} skills; delete one first`,
      });
    }
    if (outcome === 'taken') {
      throw new AppError(BotErrors.SKILL_NAME_TAKEN, {
        detail: `The bot already has a skill named "${skill.name}"; rename this one`,
      });
    }
    if (outcome === 'missing') throw new AppError(BotErrors.NOT_FOUND);
    return skill.id;
  }
}
