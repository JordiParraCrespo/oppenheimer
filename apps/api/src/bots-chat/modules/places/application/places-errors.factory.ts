import { namedCatalogErrors } from '@oppenheimer/backend-core';
import { BotErrors } from '../../../../bots/domain/bots.errors';

const { classes } = namedCatalogErrors('BotsChat', BotErrors);

/** The named classes of the `BotErrors` entries a lookup of the weather or a place raises. */
export const BotsChatWeatherRateLimitedError = classes.WEATHER_RATE_LIMITED;
export const BotsChatPlacesRateLimitedError = classes.PLACES_RATE_LIMITED;
