import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { Clock } from '@oppenheimer/backend-core';
import type { AggregateID } from '@oppenheimer/backend-ddd';
import { type HostId, type OrganizationId, WHATSAPP_ACCOUNTS_MAX } from '@oppenheimer/shared';
import type { HostAccessPort } from '../../../hosts/application/access/host-access.port';
import { HOST_ACCESS } from '../../../hosts/hosts.di-tokens';
import type { WhatsappDevicePort } from '../../application/whatsapp-device.port';
import {
  WhatsappAccountLimitReachedError,
  WhatsappAccountNotFoundError,
  WhatsappHostOfflineError,
  WhatsappHostTakenError,
  WhatsappHostUnsupportedError,
  WhatsappNoActiveOrganizationError,
} from '../../application/whatsapp-errors.factory';
import type { WhatsappAccountRepositoryPort } from '../../database/whatsapp-account.repository.port';
import { WhatsappAccountEntity } from '../../domain/whatsapp-account.entity';
import { WHATSAPP_ACCOUNT_REPOSITORY, WHATSAPP_DEVICE } from '../../whatsapp.di-tokens';
import { LinkWhatsappCommand } from './link-whatsapp.command';

/** The states in which the host holds no device to keep, so a pairing can start. */
const PAIRABLE = new Set(['pairing', 'logged_out', 'unlinked']);

/**
 * Links a number on one of the caller's hosts: asks the host's runner to pair a
 * new device, whose QR codes come back as the host's `whatsapp.state` reports.
 * The caller's number already on that host is paired again, keeping its row and
 * its messages; one that is connected is left as it is. A host holds one
 * device, so another person's number there refuses.
 */
@CommandHandler(LinkWhatsappCommand)
export class LinkWhatsappCommandHandler
  implements ICommandHandler<LinkWhatsappCommand, AggregateID>
{
  constructor(
    @Inject(HOST_ACCESS)
    private readonly hosts: HostAccessPort,
    @Inject(WHATSAPP_DEVICE)
    private readonly device: WhatsappDevicePort,
    @Inject(WHATSAPP_ACCOUNT_REPOSITORY)
    private readonly accounts: WhatsappAccountRepositoryPort,
    private readonly clock: Clock,
  ) {}

  async execute({ scope, hostId, label }: LinkWhatsappCommand): Promise<AggregateID> {
    const organizationId = scope.organizationId;
    if (!organizationId) throw new WhatsappNoActiveOrganizationError();
    await this.hosts.assertUsable(scope, hostId);
    const reach = this.device.reach(hostId);
    if (reach === 'offline') throw new WhatsappHostOfflineError();
    if (reach === 'unsupported') throw new WhatsappHostUnsupportedError();

    const account = await this.accountFor(scope, organizationId, hostId, label);
    if (!PAIRABLE.has(account.status)) return account.id;
    if (!this.device.link(hostId)) throw new WhatsappHostOfflineError();
    return account.id;
  }

  private async accountFor(
    scope: AccessScope,
    organizationId: OrganizationId,
    hostId: HostId,
    label: string | undefined,
  ): Promise<WhatsappAccountEntity> {
    const held = await this.heldBy(scope, hostId, label);
    if (held) return held;
    const account = WhatsappAccountEntity.link({
      organizationId,
      userId: scope.userId,
      hostId,
      label: label ?? '',
    });
    const outcome = await this.accounts.insert(account, WHATSAPP_ACCOUNTS_MAX);
    if (outcome === 'inserted') return account;
    if (outcome === 'limit_reached') {
      throw new WhatsappAccountLimitReachedError({
        detail: `A person links at most ${WHATSAPP_ACCOUNTS_MAX} numbers.`,
      });
    }
    // Another link of this host landed first: this one is answered as if it came after.
    const first = await this.heldBy(scope, hostId, label);
    if (!first) throw new WhatsappAccountNotFoundError({ extensions: { hostId } });
    return first;
  }

  /** The caller's number already on the host, asked to pair again when it can; null for a free host. */
  private async heldBy(
    scope: AccessScope,
    hostId: HostId,
    label: string | undefined,
  ): Promise<WhatsappAccountEntity | null> {
    const found = await this.accounts.findByHostForSystem(hostId);
    if (found.isNone()) return null;
    const account = found.unwrap();
    if (account.userId !== scope.userId || account.organizationId !== scope.organizationId) {
      throw new WhatsappHostTakenError();
    }
    if (PAIRABLE.has(account.status)) {
      account.repair(label, this.clock.now().toDate());
      await this.accounts.saveRepair(account);
    }
    return account;
  }
}
