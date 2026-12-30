import { MODULE_METADATA } from '@nestjs/common/constants';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { Test } from '@nestjs/testing';
import { commandBusFake, queryBusFake } from '../../../../__tests__/nest-fakes.spec-support';
import {
  botOwnImagesFake,
  botShownImagesFake,
} from '../../../__tests__/bot-chat-ports.spec-support';
import { botMailAccountsResolverFake } from '../../../__tests__/bots-chat-collaborators.spec-support';
import {
  type BotContributedArea,
  BotToolAreaRegistry,
} from '../../../application/tools/bot-tool-area.registry';
import { BOT_MAIL_ACCOUNTS, BOT_OWN_IMAGES, BOT_SHOWN_IMAGES } from '../../../bots-chat.di-tokens';
import { BotMailModule } from '../mail.module';

describe('BotMailModule', () => {
  // What breaks this: two areas exchanged. It compiles and starts, and moves the
  // tools within the prompt's list.
  it('contributes each area under its own name', async () => {
    const app = await Test.createTestingModule({
      providers: [
        ...Reflect.getMetadata(MODULE_METADATA.PROVIDERS, BotMailModule),
        BotToolAreaRegistry,
        { provide: QueryBus, useValue: queryBusFake() },
        { provide: CommandBus, useValue: commandBusFake() },
        { provide: BOT_MAIL_ACCOUNTS, useValue: botMailAccountsResolverFake() },
        { provide: BOT_OWN_IMAGES, useValue: botOwnImagesFake() },
        { provide: BOT_SHOWN_IMAGES, useValue: botShownImagesFake() },
      ],
    }).compile();

    const registry = app.get(BotToolAreaRegistry);
    const toolsOf = (name: BotContributedArea) =>
      registry
        .get(name)
        .definitions()
        .map((tool) => tool.name);
    expect(toolsOf('mail')).toContain('search_mail');
    expect(toolsOf('mailWrites')).toContain('mail_send');
    expect(toolsOf('mailOrganizing')).toContain('archive_mail');
  });
});
