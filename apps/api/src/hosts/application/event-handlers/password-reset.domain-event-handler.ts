import { Inject, Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { Clock } from '@oppenheimer/backend-core';
import { PasswordResetDomainEvent } from '../../../auth/domain/events/password-reset.domain-event';
import type { HostRepositoryPort } from '../../database/host.repository.port';
import type { HostPairingTokenRepositoryPort } from '../../database/host-pairing-token.repository.port';
import { HOST_PAIRING_TOKEN_REPOSITORY, HOST_REPOSITORY } from '../../hosts.di-tokens';
import { unpairHost } from '../unpairing/host-unpair.policy';

/** The fields of the event this handler reads, as the outbox delivers them. */
type PasswordReset = Pick<PasswordResetDomainEvent, 'userId' | 'resetAt'>;

/**
 * A password reset takes back the machines paired from an address nobody had
 * proven (`issuedVerified` false): a deployment that delivered no email when
 * they were paired let anyone who registered the address first pair one, and
 * the reset (or an administrator's set-password) is how the real owner takes
 * the account back. Hosts paired from a verified address stay, so a real
 * owner's reset costs them nothing.
 *
 * The unspent tokens go first, then the hosts, so a registration racing this
 * either spent its token before the revoke (and its host is found next) or
 * finds it revoked. Each host is unpaired as Remove host does (`unpairHost`), so
 * `HostUnpairedDomainEvent` stops its sessions and closes its link.
 *
 * Only what was minted up to the reset: the event is delivered at least once,
 * and a redelivery must not take a machine the owner paired afterwards.
 * A host that cannot be unpaired does not leave the others paired: its failure
 * is thrown after them, and the outbox delivers the event again.
 */
@Injectable()
export class PasswordResetUnpairsHostsDomainEventHandler {
  private readonly logger = new Logger(PasswordResetUnpairsHostsDomainEventHandler.name);

  constructor(
    @Inject(HOST_PAIRING_TOKEN_REPOSITORY)
    private readonly tokens: HostPairingTokenRepositoryPort,
    @Inject(HOST_REPOSITORY)
    private readonly hosts: HostRepositoryPort,
    private readonly clock: Clock,
  ) {}

  // `suppressErrors: false`: a failure is thrown for the outbox to retry; swallowed,
  // the event would be marked delivered with the credential still live.
  @OnEvent(PasswordResetDomainEvent.name, { suppressErrors: false })
  async handle(event: PasswordReset): Promise<void> {
    const resetAt = new Date(event.resetAt);
    const revokedTokens = await this.tokens.revokeUnspentIssuedUnverified(
      event.userId,
      resetAt,
      this.clock.now().toDate(),
    );

    let unpaired = 0;
    const failures: unknown[] = [];
    for (const listed of await this.hosts.findPairedIssuedUnverifiedBySystem(
      event.userId,
      resetAt,
    )) {
      try {
        // Each try reads the host afresh, so one another writer changed since
        // the list was read is unpaired from what it is now.
        const outcome = await unpairHost(this.hosts, this.clock, listed.id, () =>
          this.hosts.findOneByIdForMachine(listed.id),
        );
        if (outcome === 'unpaired') unpaired += 1;
      } catch (error) {
        failures.push(error);
      }
    }

    if (revokedTokens > 0 || unpaired > 0) {
      this.logger.log({
        message: 'Took back the hosts an unverified address paired, after a password reset',
        userId: event.userId,
        revokedTokens,
        unpaired,
      });
    }
    if (failures.length > 0) throw failures[0];
  }
}
