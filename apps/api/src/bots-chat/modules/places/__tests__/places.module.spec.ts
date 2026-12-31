import { MODULE_METADATA } from '@nestjs/common/constants';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { ClockModule } from '@oppenheimer/backend-core';
import { turnCredentialsFake } from '../../../../bots/__tests__/bots-ports.spec-support';
import { TURN_CREDENTIALS } from '../../../../bots/bots.di-tokens';
import { BotToolAreaRegistry } from '../../../application/tools/bot-tool-area.registry';
import { AemetWeatherGateway } from '../infrastructure/aemet-weather.gateway';
import { GooglePlacesGateway } from '../infrastructure/google-places.gateway';
import { WorldWeatherGateway } from '../infrastructure/world-weather.gateway';
import {
  PLACES,
  PLACES_USAGE_REPOSITORY,
  WEATHER_FORECAST,
  WEATHER_LOCATOR,
  WORLD_WEATHER_FORECAST,
} from '../places.di-tokens';
import { PlacesModule } from '../places.module';
import { placesUsageRepositoryFake } from './places-ports.spec-support';

/**
 * Which vendor each of the module's tokens is. Two of them share a port, so
 * exchanging them compiles and starts: Spain would lose its official warnings
 * and every place abroad would ask AEMET.
 */
describe('PlacesModule', () => {
  it('asks AEMET about Spain and one worldwide source about the rest, and names its tools', async () => {
    const app = await Test.createTestingModule({
      imports: [ClockModule],
      providers: [
        ...Reflect.getMetadata(MODULE_METADATA.PROVIDERS, PlacesModule),
        BotToolAreaRegistry,
        ConfigService,
        { provide: TURN_CREDENTIALS, useValue: turnCredentialsFake() },
      ],
    })
      .overrideProvider(PLACES_USAGE_REPOSITORY)
      .useValue(placesUsageRepositoryFake())
      .compile();

    expect(app.get(WEATHER_FORECAST)).toBeInstanceOf(AemetWeatherGateway);
    expect(app.get(PLACES)).toBeInstanceOf(GooglePlacesGateway);
    const world = app.get(WorldWeatherGateway);
    expect(app.get(WORLD_WEATHER_FORECAST)).toBe(world);
    expect(app.get(WEATHER_LOCATOR)).toBe(world);

    const registry = app.get(BotToolAreaRegistry);
    const toolsOf = (name: 'weather' | 'places') =>
      registry
        .get(name)
        .definitions()
        .map((tool) => tool.name);
    expect(toolsOf('weather')).toEqual(['weather_forecast']);
    expect(toolsOf('places')).toEqual(['places_search', 'place_details']);
  });
});
