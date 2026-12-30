import { Module } from '@nestjs/common';
import { BotsChatModule } from '../../bots-chat.module';
import { BotProductToolsFactory } from './application/bot-product-tools.factory';
import { BotWebToolsFactory } from './application/bot-web-tools.factory';
import { GuardedWebPageAdapter } from './infrastructure/guarded-web-page.adapter';
import { WEB_PAGE } from './web.di-tokens';

/** What bots read on the public web: a page, an image, and what a shop's page says of a product. */
@Module({
  // The parent, which offers these tools to a turn and keeps the images they show. It never
  // imports this module.
  imports: [BotsChatModule],
  providers: [
    ...BotsChatModule.contributeTools({
      web: BotWebToolsFactory,
      products: BotProductToolsFactory,
    }),
    { provide: WEB_PAGE, useClass: GuardedWebPageAdapter },
  ],
})
export class WebModule {}
