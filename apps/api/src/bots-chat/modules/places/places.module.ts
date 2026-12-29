import { Module } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BotsModule } from '../../../bots/bots.module';
import { BotsChatModule } from '../../bots-chat.module';
import { BotPlacesToolsFactory } from './application/bot-places-tools.factory';
import { BotWeatherToolsFactory } from './application/bot-weather-tools.factory';
import { PlacesUsageOrmEntity } from './database/places-usage.orm-entity';
import { PlacesUsageRepository } from './database/places-usage.repository';
import { PlacesUsageResponseMapper } from './dtos/places-usage-response.mapper';
import { AemetWeatherGateway } from './infrastructure/aemet-weather.gateway';
import { GooglePlacesGateway } from './infrastructure/google-places.gateway';
import { WorldWeatherGateway } from './infrastructure/world-weather.gateway';
import {
  PLACES,
  PLACES_USAGE_REPOSITORY,
  WEATHER_FORECAST,
  WEATHER_LOCATOR,
  WORLD_WEATHER_FORECAST,
} from './places.di-tokens';
import { FindPlacesUsageHttpController } from './queries/find-places-usage/find-places-usage.http.controller';
import { FindPlacesUsageQueryHandler } from './queries/find-places-usage/find-places-usage.query-handler';

/** What bots look up about places: the weather, and local businesses with their hours. */
@Module({
  imports: [
    CqrsModule,
    TypeOrmModule.forFeature([PlacesUsageOrmEntity]),
    // `TURN_CREDENTIALS`: the workspace's own Google key.
    BotsModule,
    // The parent, which offers these tools to a turn. It never imports this module.
    BotsChatModule,
  ],
  controllers: [FindPlacesUsageHttpController],
  providers: [
    FindPlacesUsageQueryHandler,
    PlacesUsageResponseMapper,
    ...BotsChatModule.contributeTools({
      weather: BotWeatherToolsFactory,
      places: BotPlacesToolsFactory,
    }),
    { provide: WEATHER_FORECAST, useClass: AemetWeatherGateway },
    WorldWeatherGateway,
    { provide: WORLD_WEATHER_FORECAST, useExisting: WorldWeatherGateway },
    { provide: WEATHER_LOCATOR, useExisting: WorldWeatherGateway },
    { provide: PLACES, useClass: GooglePlacesGateway },
    { provide: PLACES_USAGE_REPOSITORY, useClass: PlacesUsageRepository },
  ],
})
export class PlacesModule {}
