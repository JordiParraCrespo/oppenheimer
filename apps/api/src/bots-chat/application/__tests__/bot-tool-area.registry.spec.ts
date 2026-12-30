import { Test } from '@nestjs/testing';
import { z } from 'zod';
import { toolboxWith } from '../../__tests__/bot-toolbox.spec-support';
import { BotsChatModule } from '../../bots-chat.module';
import { NO_PERMISSIONS } from '../../domain/approvals/bot-tool-permission.policy';
import { type BotToolArea, defineBotTool } from '../tools/bot-tool.factory';
import { BOT_CONTRIBUTED_AREAS, BotToolAreaRegistry } from '../tools/bot-tool-area.registry';
import { BotToolboxFactory } from '../tools/bot-toolbox.factory';

/** Where the toolbox's constructor takes the tools of a bot's routines; WhatsApp's come next. */
const ROUTINES = 5;
/** Where the toolbox's constructor takes the tools of a bot's peers; those that draw come next. */
const PEERS = 9;

const area = (name: string): BotToolArea => ({
  group: 'web',
  definitions: () => [
    defineBotTool({
      name,
      scope: 'bots:read',
      description: `${name}.`,
      input: z.object({}),
      summarize: () => name,
      run: async () => 'ok',
    }),
  ],
});

/**
 * A submodule's tools reach the bots through the registry alone, so one left
 * out of `app.module.ts` would take them away with no error anywhere.
 */
describe('the tools that submodules contribute', () => {
  // What breaks this: a missing contribution read as an empty area.
  it('stop the start when one is missing', () => {
    const registry = new BotToolAreaRegistry();
    for (const name of BOT_CONTRIBUTED_AREAS) {
      if (name !== 'places') registry.register(name, area(`from_${name}`));
    }
    const toolbox = toolboxWith(registry);
    expect(() => toolbox.onApplicationBootstrap()).toThrow('"places"');
    registry.register('places', area('places_search'));
    expect(() => toolbox.onApplicationBootstrap()).not.toThrow();
  });

  // What breaks this: tools listed as they registered, or moved within the list.
  // The prompt names them in the toolbox's order, and a prompt that changes
  // loses its cache.
  it('stand where the toolbox lists them, whichever registered first', () => {
    const registry = new BotToolAreaRegistry();
    registry.register('products', area('product_lookup'));
    registry.register('places', area('places_search'));
    registry.register('weather', area('weather_forecast'));
    registry.register('web', area('web_fetch'));
    registry.register('mailOrganizing', area('archive_mail'));
    registry.register('mailWrites', area('mail_send'));
    registry.register('mail', area('search_mail'));
    const drawn = ['mail', 'mailWrites', 'mailOrganizing', 'web', 'weather', 'places', 'products'];
    for (const name of BOT_CONTRIBUTED_AREAS) {
      if (!drawn.includes(name)) registry.register(name, area(`from_${name}`));
    }
    // Each area of the module's own offers one tool, named by its place in the constructor.
    const own = Array.from({ length: BotToolboxFactory.length - 1 }, (_, i) => area(`own_${i}`));
    const names = toolboxWith(registry, own)
      .catalog(null, { preset: 'full', permissions: NO_PERMISSIONS })
      .map(({ name }) => name);
    const mail = names.indexOf('search_mail');
    expect(names.slice(mail - 1, mail + 4)).toEqual([
      `own_${ROUTINES}`,
      'search_mail',
      'mail_send',
      'archive_mail',
      `own_${ROUTINES + 1}`,
    ]);
    const at = names.indexOf('web_fetch');
    expect(names.slice(at - 1, at + 5)).toEqual([
      `own_${PEERS}`,
      'web_fetch',
      'weather_forecast',
      'places_search',
      'product_lookup',
      `own_${PEERS + 1}`,
    ]);
  });

  // What breaks this: a name added for the next submodule that the toolbox does not list.
  it('are all offered, each name there is', () => {
    const registry = new BotToolAreaRegistry();
    for (const name of BOT_CONTRIBUTED_AREAS) registry.register(name, area(`from_${name}`));
    const tools = toolboxWith(registry).catalog(null, {
      preset: 'full',
      permissions: NO_PERMISSIONS,
    });
    expect(tools.map(({ name }) => name).sort()).toEqual(
      BOT_CONTRIBUTED_AREAS.map((name) => `from_${name}`).sort(),
    );
  });

  it('refuse a second module under a name that is taken', () => {
    const registry = new BotToolAreaRegistry();
    registry.register('places', area('places_search'));
    expect(() => registry.register('places', area('other'))).toThrow('Two modules');
  });

  // What breaks this: a contribution that Nest builds and that no name reaches,
  // or two of them exchanged.
  it('reach the registry under their own names when Nest builds them', async () => {
    class WeatherTools {
      readonly group = 'web';
      definitions = () => [];
    }
    class PlacesTools extends WeatherTools {}
    const app = await Test.createTestingModule({
      providers: [
        BotToolAreaRegistry,
        ...BotsChatModule.contributeTools({ weather: WeatherTools, places: PlacesTools }),
      ],
    }).compile();
    const registry = app.get(BotToolAreaRegistry);
    expect(registry.get('weather')).toBe(app.get(WeatherTools));
    expect(registry.get('places')).toBe(app.get(PlacesTools));
  });
});
