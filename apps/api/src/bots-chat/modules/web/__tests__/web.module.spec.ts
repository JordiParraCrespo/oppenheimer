import { MODULE_METADATA } from '@nestjs/common/constants';
import { Test } from '@nestjs/testing';
import { ClockModule } from '@oppenheimer/backend-core';
import { botShownImagesFake } from '../../../__tests__/bot-chat-ports.spec-support';
import { BotToolAreaRegistry } from '../../../application/tools/bot-tool-area.registry';
import { BOT_SHOWN_IMAGES } from '../../../bots-chat.di-tokens';
import { WebModule } from '../web.module';

describe('WebModule', () => {
  // What breaks this: the two areas exchanged. It compiles and starts, and moves the
  // tools within the prompt's list.
  it('contributes each area under its own name', async () => {
    const app = await Test.createTestingModule({
      imports: [ClockModule],
      providers: [
        ...Reflect.getMetadata(MODULE_METADATA.PROVIDERS, WebModule),
        BotToolAreaRegistry,
        { provide: BOT_SHOWN_IMAGES, useValue: botShownImagesFake() },
      ],
    }).compile();

    const registry = app.get(BotToolAreaRegistry);
    const toolsOf = (name: 'web' | 'products') =>
      registry
        .get(name)
        .definitions()
        .map((tool) => tool.name);
    expect(toolsOf('web')).toEqual(['web_fetch', 'show_image']);
    expect(toolsOf('products')).toEqual(['product_lookup']);
  });
});
