import { Module } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';
import { BotsChatModule } from '../../bots-chat.module';
import { BotMailChatFilesResolver } from './application/bot-mail-chat-files.resolver';
import { BotMailOrganizeToolsFactory } from './application/bot-mail-organize-tools.factory';
import { BotMailToolsFactory } from './application/bot-mail-tools.factory';
import { BotMailWriteToolsFactory } from './application/bot-mail-write-tools.factory';

/**
 * What bots do with the owner's Gmail: read it, draft and send, and organize it.
 * Gmail itself is the `mail` module's, reached through its commands and queries.
 */
@Module({
  imports: [
    CqrsModule,
    // The parent, which offers these tools to a turn, names the account a call means and
    // keeps the chat's images. It never imports this module.
    BotsChatModule,
  ],
  providers: [
    ...BotsChatModule.contributeTools({
      mail: BotMailToolsFactory,
      mailWrites: BotMailWriteToolsFactory,
      mailOrganizing: BotMailOrganizeToolsFactory,
    }),
    BotMailChatFilesResolver,
  ],
})
export class BotMailModule {}
