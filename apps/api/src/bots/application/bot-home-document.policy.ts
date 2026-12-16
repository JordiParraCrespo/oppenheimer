import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { AppError } from '@oppenheimer/backend-core';
import type { BotDocumentName } from '@oppenheimer/shared';
import { BOT_HOME_FILES } from '../bots.di-tokens';
import type { BotEntity } from '../domain/bot.entity';
import { BOT_HOME_FILE_OF, botDocumentsOnHost, botHomeName } from '../domain/bot-home.policy';
import { BotErrors } from '../domain/bots.errors';
import type { BotHomeFilesPort } from './bot-home-files.port';

/**
 * A change to a document from Settings, a save or a restore, as it reaches a
 * bot that works on its host: written into its home first, and the caller
 * saves the revision only once this returns. The write lands only over
 * `base`, what Settings showed, so an edit the bot made there since is never
 * overwritten. A bot whose documents are not on a host takes nothing here.
 */
@Injectable()
export class BotHomeDocumentPolicy {
  constructor(@Inject(BOT_HOME_FILES) private readonly homes: BotHomeFilesPort) {}

  async writeThrough(
    bot: BotEntity,
    name: BotDocumentName,
    change: { content: string; base: string; revision: number },
  ): Promise<void> {
    if (!botDocumentsOnHost(bot) || !bot.homeHostId) return;
    const onHost = await this.homes.write(bot.homeHostId, {
      home: botHomeName(bot.id),
      bot: bot.id,
      file: BOT_HOME_FILE_OF[name],
      content: change.content,
      base: change.base,
      step: randomUUID(),
    });
    if (onHost.kind === 'changed') {
      throw new AppError(BotErrors.DOCUMENT_CONFLICT, {
        detail: `${name} changed on the bot's host since it was loaded; reload it to see the bot's edit`,
        extensions: { revision: change.revision },
      });
    }
    if (onHost.kind !== 'written' && onHost.kind !== 'no_home') {
      throw new AppError(BotErrors.HOME_UNREACHABLE, {
        detail: 'detail' in onHost && onHost.detail ? onHost.detail : onHost.kind,
        extensions: { reason: onHost.kind },
      });
    }
  }
}
