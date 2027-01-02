import { Inject, Injectable } from '@nestjs/common';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { Clock } from '@oppenheimer/backend-core';
import {
  type HostId,
  type OrganizationId,
  TELEGRAM_ACCOUNTS_MAX,
  type TelegramAccountStatus,
} from '@oppenheimer/shared';
import type { TelegramAccountRepositoryPort } from '../database/telegram-account.repository.port';
import { TelegramAccountEntity } from '../domain/telegram-account.entity';
import { TELEGRAM_ACCOUNT_REPOSITORY } from '../telegram.di-tokens';
import {
  TelegramAccountLimitReachedError,
  TelegramAccountNotFoundError,
  TelegramHostTakenError,
} from './telegram-errors.factory';

interface LinkedAccount {
  account: TelegramAccountEntity;
  /** What a refused token puts the account back to. */
  statusBefore: TelegramAccountStatus;
}

/** The account a connect on a host is for: the caller's one already there, or a new one. */
@Injectable()
export class TelegramHostAccountResolver {
  constructor(
    @Inject(TELEGRAM_ACCOUNT_REPOSITORY)
    private readonly accounts: TelegramAccountRepositoryPort,
    private readonly clock: Clock,
  ) {}

  /**
   * Of two first connects at once one inserts, and the other is answered as if
   * it came after: with the same account, or refused as another person's.
   */
  async open(
    scope: AccessScope,
    organizationId: OrganizationId,
    hostId: HostId,
    label: string | undefined,
  ): Promise<LinkedAccount> {
    const held = await this.heldBy(scope, hostId, label);
    if (held) return held;
    const account = TelegramAccountEntity.link({
      organizationId,
      userId: scope.userId,
      hostId,
      label: label ?? '',
    });
    const outcome = await this.accounts.insert(account, TELEGRAM_ACCOUNTS_MAX);
    if (outcome === 'inserted') return { account, statusBefore: 'unlinked' };
    if (outcome === 'limit_reached') {
      throw new TelegramAccountLimitReachedError({
        detail: `A person connects at most ${TELEGRAM_ACCOUNTS_MAX} Telegram bots.`,
      });
    }
    const first = await this.heldBy(scope, hostId, label);
    if (!first) throw new TelegramAccountNotFoundError({ extensions: { hostId } });
    return first;
  }

  /** The caller's bot already on the host, connecting again; null for a free host. */
  private async heldBy(
    scope: AccessScope,
    hostId: HostId,
    label: string | undefined,
  ): Promise<LinkedAccount | null> {
    const found = await this.accounts.findByHostForSystem(hostId);
    if (found.isNone()) return null;
    const account = found.unwrap();
    if (account.userId !== scope.userId || account.organizationId !== scope.organizationId) {
      throw new TelegramHostTakenError();
    }
    const statusBefore = account.status;
    account.reconnect(label, this.clock.now().toDate());
    await this.accounts.saveReconnect(account);
    return { account, statusBefore };
  }
}
