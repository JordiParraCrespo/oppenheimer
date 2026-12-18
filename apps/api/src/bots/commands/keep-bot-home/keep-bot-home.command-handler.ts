import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { AppError } from '@oppenheimer/backend-core';
import { BOT_HOME_BUNDLES, BOT_REPOSITORY } from '../../bots.di-tokens';
import type { BotRepositoryPort } from '../../database/bot.repository.port';
import { BotErrors } from '../../domain/bots.errors';
import type { BotHomeBundlesPort } from '../../infrastructure/bot-home-bundles.port';
import { KeepBotHomeCommand } from './keep-bot-home.command';

/**
 * Keeps a bot's home off its host, so the home can move. Only the bot's
 * home host speaks for it: any other host, and a bot that does not exist,
 * is "not found", so a host cannot probe which bots there are.
 */
@CommandHandler(KeepBotHomeCommand)
export class KeepBotHomeCommandHandler implements ICommandHandler<KeepBotHomeCommand, void> {
  constructor(
    @Inject(BOT_REPOSITORY)
    private readonly bots: BotRepositoryPort,
    @Inject(BOT_HOME_BUNDLES)
    private readonly bundles: BotHomeBundlesPort,
  ) {}

  async execute({ hostId, botId, bundle }: KeepBotHomeCommand): Promise<void> {
    const found = await this.bots.findForHomeHost(hostId, botId);
    if (found.isNone()) throw new AppError(BotErrors.NOT_FOUND);
    await this.bundles.keep(found.unwrap().id, bundle);
  }
}
