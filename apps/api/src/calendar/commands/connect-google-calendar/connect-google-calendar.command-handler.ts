import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { requireTenant } from '@oppenheimer/backend-authz';
import { AppError, Clock } from '@oppenheimer/backend-core';
import type { AggregateID } from '@oppenheimer/backend-ddd';
import { GOOGLE_CALENDAR_ACCOUNTS_MAX, type OrganizationId } from '@oppenheimer/shared';
import * as Calendar from '../../application/calendar-errors.factory';
import { GoogleConnectStateResolver } from '../../application/google-connect-state.resolver';
import {
  CALENDAR_CONNECTION_REPOSITORY,
  CALENDAR_PROVIDER,
  TOKEN_SEALER,
} from '../../calendar.di-tokens';
import type { CalendarConnectionRepositoryPort } from '../../database/calendar-connection.repository.port';
import { heldAccountOf, nextColorIndex } from '../../domain/calendar-accounts.policy';
import {
  CalendarConnectionEntity,
  type CalendarGrantProps,
} from '../../domain/calendar-connection.entity';
import {
  type CalendarGrant,
  type CalendarProviderPort,
  GOOGLE_CALENDAR_SCOPE,
} from '../../infrastructure/calendar-provider.port';
import type { TokenSealerPort } from '../../infrastructure/token-sealer.port';
import { ConnectGoogleCalendarCommand } from './connect-google-calendar.command';

/**
 * Finishes connecting a Google account: the state is spent first, so a stolen
 * redirect cannot be replayed, then the code is exchanged once. A grant without
 * a refresh token, without the calendar permission or without an ID token
 * (which says which account it is) is refused rather than stored.
 *
 * An account the person already connected is reconnected in place, keeping its
 * colour: matched by Google's `sub`, or, for a row kept before subjects were,
 * by its address, which keys that row. Any other is a new connection, up to
 * five, in the lowest colour none of the person's others holds. One that finds
 * another connect landed meanwhile (`taken`) decides again, as if after it.
 */
@CommandHandler(ConnectGoogleCalendarCommand)
export class ConnectGoogleCalendarCommandHandler
  implements ICommandHandler<ConnectGoogleCalendarCommand, AggregateID>
{
  constructor(
    @Inject(CALENDAR_PROVIDER)
    private readonly provider: CalendarProviderPort,
    @Inject(TOKEN_SEALER)
    private readonly sealer: TokenSealerPort,
    @Inject(CALENDAR_CONNECTION_REPOSITORY)
    private readonly connections: CalendarConnectionRepositoryPort,
    private readonly states: GoogleConnectStateResolver,
    private readonly clock: Clock,
  ) {}

  async execute({ scope, input }: ConnectGoogleCalendarCommand): Promise<AggregateID> {
    requireTenant(scope);
    if (!this.provider.isConfigured() || !this.sealer.isConfigured()) {
      throw new Calendar.CalendarGoogleNotConfiguredError();
    }
    await this.states.redeem(input.state, scope.userId, scope.organizationId);

    const grant = await this.exchange(input.code);
    if (!grant.refreshToken || !grant.scopes.includes(GOOGLE_CALENDAR_SCOPE)) {
      throw refused(
        grant.refreshToken
          ? 'The calendar permission was not granted'
          : 'Google returned no refresh token',
      );
    }
    if (!grant.account) throw refused('Google returned no ID token naming the account');
    return this.keep(scope, scope.organizationId, {
      accountEmail: grant.account.email,
      accountSubject: grant.account.subject,
      refreshTokenSealed: this.sealer.seal(grant.refreshToken),
      scopes: grant.scopes,
    });
  }

  private async keep(
    scope: ConnectGoogleCalendarCommand['scope'],
    organizationId: OrganizationId,
    grant: CalendarGrantProps,
  ): Promise<AggregateID> {
    const held = await this.connections.findAllOwn(scope);
    const same = heldAccountOf(held, grant);
    if (same) {
      same.reconnect(grant, this.clock.now().toDate());
      await this.connections.saveGrant(same);
      return same.id;
    }
    const colorIndex = nextColorIndex(held.map((row) => row.colorIndex));
    if (colorIndex === null) throw new Calendar.CalendarGoogleAccountLimitReachedError();
    const connection = CalendarConnectionEntity.connect({
      organizationId,
      userId: scope.userId,
      colorIndex,
      ...grant,
    });
    const outcome = await this.connections.insert(connection, GOOGLE_CALENDAR_ACCOUNTS_MAX);
    if (outcome === 'limit_reached') throw new Calendar.CalendarGoogleAccountLimitReachedError();
    if (outcome === 'taken') return this.keep(scope, organizationId, grant);
    return connection.id;
  }

  private async exchange(code: string): Promise<CalendarGrant> {
    try {
      return await this.provider.exchange(code);
    } catch (error) {
      // Google's quota (`CALENDAR_010`) is not a refused code.
      if (error instanceof AppError) throw error;
      throw refused('Google refused the authorization code', error);
    }
  }
}

function refused(detail: string, cause?: unknown) {
  return new Calendar.CalendarGoogleGrantRefusedError({ detail, cause });
}
