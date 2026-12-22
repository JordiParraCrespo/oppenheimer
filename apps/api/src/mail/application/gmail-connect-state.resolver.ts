import { Injectable } from '@nestjs/common';
import {
  type CacheKey,
  CacheService,
  cacheKey,
  issueSingleUseTicket,
} from '@oppenheimer/backend-cache';
import { AppError } from '@oppenheimer/backend-core';
import { MailErrors } from '../domain/mail.errors';

/** Long enough to read Google's consent screen; single use is the real control. */
const STATE_TTL_SECONDS = 900;

interface ConnectState {
  userId: string;
  organizationId: string;
}

function stateKey(state: string): CacheKey<ConnectState> {
  return cacheKey('mail:gmail-state', state);
}

/**
 * The OAuth `state` of Connect Gmail, the shape Connect GitHub's install
 * state has: minted when a person starts, echoed by Google on the redirect, redeemed
 * once by the person who started it in the workspace they started it in. Every
 * failure is the same `MAIL_005`.
 */
@Injectable()
export class GmailConnectStateResolver {
  constructor(private readonly cache: CacheService) {}

  async mint(userId: string, organizationId: string): Promise<{ state: string; expiresAt: Date }> {
    const issued = await issueSingleUseTicket(
      this.cache,
      stateKey,
      { userId, organizationId },
      STATE_TTL_SECONDS,
    );
    if (!issued) throw new AppError(MailErrors.GMAIL_STATE_REJECTED);
    return { state: issued.ticket, expiresAt: issued.expiresAt };
  }

  async redeem(state: string, userId: string, organizationId: string): Promise<void> {
    const claim = await this.cache.take(stateKey(state));
    if (!claim || claim.userId !== userId || claim.organizationId !== organizationId) {
      throw new AppError(MailErrors.GMAIL_STATE_REJECTED);
    }
  }
}
