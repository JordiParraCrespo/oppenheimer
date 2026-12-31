import { Injectable } from '@nestjs/common';
import {
  type CacheKey,
  CacheService,
  cacheKey,
  issueSingleUseTicket,
} from '@oppenheimer/backend-cache';
import type { OrganizationId, UserId } from '@oppenheimer/shared';
import { CalendarGoogleStateRejectedError } from './calendar-errors.factory';

/** Long enough to read Google's consent screen; single use is the real control. */
const STATE_TTL_SECONDS = 900;

interface ConnectState {
  userId: UserId;
  organizationId: OrganizationId;
}

function stateKey(state: string): CacheKey<ConnectState> {
  return cacheKey('calendar:google-state', state);
}

/**
 * The OAuth `state` of Connect Google Calendar, the shape Connect GitHub's install
 * state has: minted when a person starts, echoed by Google on the redirect, redeemed
 * once by the person who started it in the workspace they started it in. Every
 * failure is the same `CALENDAR_005`.
 */
@Injectable()
export class GoogleConnectStateResolver {
  constructor(private readonly cache: CacheService) {}

  async mint(
    userId: UserId,
    organizationId: OrganizationId,
  ): Promise<{ state: string; expiresAt: Date }> {
    const issued = await issueSingleUseTicket(
      this.cache,
      stateKey,
      { userId, organizationId },
      STATE_TTL_SECONDS,
    );
    if (!issued) throw new CalendarGoogleStateRejectedError();
    return { state: issued.ticket, expiresAt: issued.expiresAt };
  }

  async redeem(state: string, userId: UserId, organizationId: OrganizationId): Promise<void> {
    const claim = await this.cache.take(stateKey(state));
    if (!claim || claim.userId !== userId || claim.organizationId !== organizationId) {
      throw new CalendarGoogleStateRejectedError();
    }
  }
}
