import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { AppError, Clock } from '@oppenheimer/backend-core';
import { ArgumentInvalidException } from '@oppenheimer/backend-ddd';
import type { HostId } from '@oppenheimer/shared';
import {
  HostNotConfiguredError,
  HostPairingTokenRejectedError,
} from '../../application/host-errors.factory';
import type { HostRepositoryPort } from '../../database/host.repository.port';
import type { HostPairingTokenRepositoryPort } from '../../database/host-pairing-token.repository.port';
import { HostEntity } from '../../domain/host.entity';
import { registerPropsOf } from '../../domain/host-registration.factory';
import { hashPairingTokenSecret } from '../../domain/pairing/pairing-token-secret.factory';
import { HOST_PAIRING_TOKEN_REPOSITORY, HOST_REPOSITORY } from '../../hosts.di-tokens';
import { keyFingerprint } from '../../infrastructure/host-assertion.util';
import { RunnerReleaseConfig } from '../../infrastructure/runner-release.config';
import { RegisterHostCommand } from './register-host.command';

/** Every reason at once, because the endpoint will not say which applied. */
const REJECTION_DETAIL =
  'The token is expired, already used, or revoked; mint a new one in Add host.';

/** What the machine is told, and what it pins from then on. */
export interface RegisterHostResult {
  hostId: HostId;
  /**
   * The account the host is now paired with, its owner. The runner keeps it
   * and names the top level of its work folder by it, so no command
   * the control plane sends it later has to say whose the work is.
   */
  accountId: string;
  fingerprint: string;
  channel: string;
  releaseBaseUrl: string;
}

@CommandHandler(RegisterHostCommand)
export class RegisterHostCommandHandler
  implements ICommandHandler<RegisterHostCommand, RegisterHostResult>
{
  constructor(
    @Inject(HOST_REPOSITORY)
    private readonly hosts: HostRepositoryPort,
    @Inject(HOST_PAIRING_TOKEN_REPOSITORY)
    private readonly tokens: HostPairingTokenRepositoryPort,
    private readonly release: RunnerReleaseConfig,
    private readonly clock: Clock,
  ) {}

  async execute(command: RegisterHostCommand): Promise<RegisterHostResult> {
    const controlPlaneFingerprint = this.release.controlPlaneFingerprint;
    // Without a key of its own there is nothing for the runner to pin, and a
    // host that cannot pin the control plane would talk to anyone.
    if (!this.release.isConfigured || !controlPlaneFingerprint) {
      const detail = 'This deployment has no runner release or signing key configured.';
      throw new HostNotConfiguredError({ detail });
    }

    const fingerprint = keyFingerprint(command.publicKey);
    if (!fingerprint) throw new ArgumentInvalidException('publicKey must be a 32-byte Ed25519 key');

    const tokenHash = hashPairingTokenSecret(command.token);
    const registered = await this.hosts.redeemAndRegister({
      tokenHash,
      redeemedFromIp: command.redeemedFromIp,
      now: this.clock.now().toDate(),
      host: (token) =>
        HostEntity.register(
          registerPropsOf({
            id: token.redeemedHostId,
            ownerUserId: token.ownerUserId,
            // The token named the machine before it existed, which is the whole
            // point of naming it there; the runner's own detected name is the
            // fallback for a token that carries none.
            name: token.intendedName || command.name,
            publicKey: command.publicKey,
            publicKeyFingerprint: fingerprint,
            facts: command.facts,
            pairingTokenId: token.id,
            issuedVerified: token.issuedVerified,
          }),
        ),
    });

    const host = registered.isSome()
      ? registered.unwrap()
      : await this.hostFromRetry(tokenHash, fingerprint);

    return {
      hostId: host.id,
      accountId: host.ownerUserId,
      fingerprint: controlPlaneFingerprint,
      channel: this.release.channel,
      releaseBaseUrl: this.release.releaseBaseUrl ?? '',
    };
  }

  /**
   * The burn claimed nothing — used, expired, revoked or never real, one answer
   * for all four. The exception is a machine retrying after a response it never
   * received: it proves that by presenting the key the spent token already
   * paired, and gets back the host it created the first time.
   */
  private async hostFromRetry(tokenHash: string, fingerprint: string): Promise<HostEntity> {
    const found = await this.tokens.findOneByHash(tokenHash);
    const redeemedHostId = found.isSome() ? found.unwrap().redeemedHostId : null;
    if (!redeemedHostId) throw this.rejected();

    const host = await this.hosts.findOneByIdForMachine(redeemedHostId);
    if (host.isNone() || !host.unwrap().hasFingerprint(fingerprint)) throw this.rejected();

    return host.unwrap();
  }

  private rejected(): AppError {
    return new HostPairingTokenRejectedError({ detail: REJECTION_DETAIL });
  }
}
