import { Inject, Logger } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { loggedError } from '@oppenheimer/backend-core';
import type { AggregateID } from '@oppenheimer/backend-ddd';
import { TELEGRAM_ACCOUNTS_MAX, type TelegramAccountStatus } from '@oppenheimer/shared';
import type { HostAccessPort } from '../../../hosts/application/host-access.port';
import { HOST_ACCESS } from '../../../hosts/hosts.di-tokens';
import type {
  TelegramDevicePort,
  TelegramLinkRefusal,
} from '../../application/telegram-device.port';
import {
  TelegramAccountLimitReachedError,
  TelegramAccountNotFoundError,
  TelegramHostOfflineError,
  TelegramHostTakenError,
  TelegramNoActiveOrganizationError,
} from '../../application/telegram-errors.factory';
import { requireTelegramHost } from '../../application/telegram-host.policy';
import { telegramRefusalNotRecordedLog } from '../../application/telegram-log.factory';
import type { TelegramAccountRepositoryPort } from '../../database/telegram-account.repository.port';
import { TelegramAccountEntity } from '../../domain/telegram-account.entity';
import { TELEGRAM_ACCOUNT_REPOSITORY, TELEGRAM_DEVICE } from '../../telegram.di-tokens';
import { LinkTelegramCommand } from './link-telegram.command';

interface LinkedAccount {
  account: TelegramAccountEntity;
  /** What a refused token puts the account back to. */
  statusBefore: TelegramAccountStatus;
}

/**
 * Connects a Telegram bot on one of the caller's hosts: hands the host's runner
 * the bot's token, which it checks with Telegram, keeps, and polls with. The
 * host's `telegram.state` tells how it went; a token the host refuses marks the
 * account `revoked` with the host's reason, so Settings offers to connect
 * again. The caller's bot already on that host takes the token too, keeping its
 * row and its messages: that is how a revoked token is replaced. A host holds
 * one Telegram bot, so another person's there refuses. The token is never
 * stored or logged here.
 */
@CommandHandler(LinkTelegramCommand)
export class LinkTelegramCommandHandler
  implements ICommandHandler<LinkTelegramCommand, AggregateID>
{
  private readonly logger = new Logger(LinkTelegramCommandHandler.name);

  constructor(
    @Inject(HOST_ACCESS)
    private readonly hosts: HostAccessPort,
    @Inject(TELEGRAM_DEVICE)
    private readonly device: TelegramDevicePort,
    @Inject(TELEGRAM_ACCOUNT_REPOSITORY)
    private readonly accounts: TelegramAccountRepositoryPort,
  ) {}

  async execute({ scope, hostId, token, label }: LinkTelegramCommand): Promise<AggregateID> {
    const organizationId = scope.organizationId;
    if (!organizationId) throw new TelegramNoActiveOrganizationError();
    await this.hosts.assertUsable(scope, hostId);
    requireTelegramHost(this.device, hostId);

    const { account, statusBefore } = await this.accountFor(scope, organizationId, hostId, label);
    const attempt = this.device.link(hostId, token);
    if (!attempt.sent) throw new TelegramHostOfflineError();
    void attempt.refused
      .then((refusal) =>
        refusal ? this.refused(hostId, account.id, refusal, statusBefore) : undefined,
      )
      .catch((error: unknown) =>
        this.logger.warn(telegramRefusalNotRecordedLog({ hostId, error: loggedError(error) })),
      );
    return account.id;
  }

  /** The host would not take the token: the account says so until the next try. */
  private async refused(
    hostId: string,
    accountId: string,
    refusal: TelegramLinkRefusal,
    statusBefore: TelegramAccountStatus,
  ): Promise<void> {
    const found = await this.accounts.findByHostForSystem(hostId);
    if (found.isNone()) return;
    const account = found.unwrap();
    // A newer connect, or a disconnect, may have replaced the row meanwhile.
    if (account.id !== accountId || account.status !== 'connecting') return;
    account.refuseToken(refusal, statusBefore);
    await this.accounts.save(account);
  }

  private async accountFor(
    scope: AccessScope,
    organizationId: string,
    hostId: string,
    label: string | undefined,
  ): Promise<LinkedAccount> {
    const held = await this.heldBy(scope, hostId, label);
    if (held) return held;
    if ((await this.accounts.findAllOwn(scope)).length >= TELEGRAM_ACCOUNTS_MAX) {
      throw new TelegramAccountLimitReachedError({
        detail: `A person connects at most ${TELEGRAM_ACCOUNTS_MAX} Telegram bots.`,
      });
    }
    const account = TelegramAccountEntity.link({
      organizationId,
      userId: scope.userId,
      hostId,
      label: label ?? '',
    });
    if (await this.accounts.insert(account)) return { account, statusBefore: 'unlinked' };
    // Another connect on this host landed first: this one is answered as if it came after.
    const first = await this.heldBy(scope, hostId, label);
    if (!first) throw new TelegramAccountNotFoundError({ extensions: { hostId } });
    return first;
  }

  /** The caller's bot already on the host, connecting again; null for a free host. */
  private async heldBy(
    scope: AccessScope,
    hostId: string,
    label: string | undefined,
  ): Promise<LinkedAccount | null> {
    const found = await this.accounts.findByHostForSystem(hostId);
    if (found.isNone()) return null;
    const account = found.unwrap();
    if (account.userId !== scope.userId || account.organizationId !== scope.organizationId) {
      throw new TelegramHostTakenError();
    }
    const statusBefore = account.status;
    account.reconnect(label);
    await this.accounts.saveReconnect(account);
    return { account, statusBefore };
  }
}
