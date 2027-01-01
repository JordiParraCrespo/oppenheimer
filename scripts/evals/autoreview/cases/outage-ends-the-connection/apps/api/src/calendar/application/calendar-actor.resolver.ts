import { Inject, Injectable, Logger } from '@nestjs/common';
import { Clock, Duration, loggedError, type Time } from '@oppenheimer/backend-core';
import type { UserId } from '@oppenheimer/shared';
import {
  CALENDAR_GRANT_REPOSITORY,
  CALENDAR_OAUTH,
  CALENDAR_TOKEN_SEALER,
} from '../calendar.di-tokens';
import type {
  CalendarGrantRecord,
  CalendarGrantRepositoryPort,
} from '../database/calendar-grant.repository.port';
import type { CalendarOauthPort } from '../infrastructure/calendar-oauth.port';
import type { CalendarTokenSealerPort } from '../infrastructure/calendar-token-sealer.port';

/** Renewed this long before it lapses, so a request never races it. */
const RENEW_MARGIN = Duration.minutes(5);

/**
 * The token to read a person's calendar with. It lasts an hour and is renewed with
 * the refresh token they gave when they connected. A connection that is of no more
 * use is removed, and Settings asks them to connect again.
 */
@Injectable()
export class CalendarActorResolver {
  private readonly logger = new Logger(CalendarActorResolver.name);

  constructor(
    @Inject(CALENDAR_GRANT_REPOSITORY)
    private readonly grants: CalendarGrantRepositoryPort,
    @Inject(CALENDAR_OAUTH)
    private readonly oauth: CalendarOauthPort,
    @Inject(CALENDAR_TOKEN_SEALER)
    private readonly sealer: CalendarTokenSealerPort,
    private readonly clock: Clock,
  ) {}

  /** A token that works for the next minutes, or null when the person must connect. */
  async tokenFor(userId: UserId): Promise<string | null> {
    const found = await this.grants.findByUserId(userId);
    if (found.isNone()) return null;
    const grant = found.unwrap();
    try {
      if (isFresh(grant, this.clock.now())) return this.sealer.open(grant.accessTokenSealed);
      return await this.renewed(grant);
    } catch (error) {
      this.logger.warn({
        message: 'A calendar connection could not be used; the person must connect again',
        userId,
        error: loggedError(error),
      });
      await this.grants.remove(grant);
      return null;
    }
  }

  private async renewed(grant: CalendarGrantRecord): Promise<string> {
    const tokens = await this.oauth.refresh(this.sealer.open(grant.refreshTokenSealed));
    await this.grants.replace(grant, {
      accessTokenSealed: this.sealer.seal(tokens.accessToken),
      accessTokenExpiresAt: tokens.expiresAt,
    });
    return tokens.accessToken;
  }
}

function isFresh(grant: CalendarGrantRecord, now: Time): boolean {
  return grant.accessTokenExpiresAt.getTime() > now.plus(RENEW_MARGIN).toDate().getTime();
}
