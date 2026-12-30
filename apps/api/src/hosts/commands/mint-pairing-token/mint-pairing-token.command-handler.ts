import { Inject } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { Clock, Duration, requireFound, Time } from '@oppenheimer/backend-core';
import type { CredentialIssuancePort } from '../../../auth/application/credential-issuance.port';
import { CREDENTIAL_ISSUANCE } from '../../../auth/auth.di-tokens';
import {
  HostNotConfiguredError,
  HostPairingTokenNotFoundError,
  HostTooManyPairingTokensError,
} from '../../application/host-errors.factory';
import type { HostPairingTokenRepositoryPort } from '../../database/host-pairing-token.repository.port';
import { HostPairingTokenEntity } from '../../domain/pairing/host-pairing-token.entity';
import { generatePairingTokenSecret } from '../../domain/pairing/pairing-token-secret.factory';
import { HOST_PAIRING_TOKEN_REPOSITORY } from '../../hosts.di-tokens';
import { RunnerReleaseConfig } from '../../infrastructure/runner-release.config';
import { MintPairingTokenCommand } from './mint-pairing-token.command';

/**
 * Not just the id: the secret exists only here (the row holds its digest), and
 * re-reading a row this transaction just wrote would be a second read of
 * something already in hand.
 */
export interface MintPairingTokenResult {
  token: HostPairingTokenEntity;
  installCommand: string;
  installScriptSha256: string | null;
  agentPrompt: string;
}

/**
 * Where the deployment delivers email the account must have proven its
 * address first (`CREDENTIAL_ISSUANCE`), or whoever registered it first would
 * pair a machine; where it delivers none the token records that the address
 * was unproven (`issuedVerified`), and a later reset unpairs its host.
 */
@CommandHandler(MintPairingTokenCommand)
export class MintPairingTokenCommandHandler
  implements ICommandHandler<MintPairingTokenCommand, MintPairingTokenResult>
{
  constructor(
    @Inject(HOST_PAIRING_TOKEN_REPOSITORY)
    private readonly tokens: HostPairingTokenRepositoryPort,
    private readonly release: RunnerReleaseConfig,
    private readonly configService: ConfigService,
    @Inject(CREDENTIAL_ISSUANCE)
    private readonly issuance: CredentialIssuancePort,
    private readonly clock: Clock,
  ) {}

  async execute(command: MintPairingTokenCommand): Promise<MintPairingTokenResult> {
    // With no runner release to point at there is nothing to hand the machine,
    // and minting a credential nobody could spend would be worse than refusing.
    if (!this.release.isConfigured) {
      throw new HostNotConfiguredError({
        detail:
          'No runner release is configured, so there is no install command to hand a machine.',
      });
    }

    // After the deployment's answer, so `GET /health/capabilities` still says
    // what minting would.
    const issuance = await this.issuance.assertMayIssue(command.userId);

    const now = this.clock.now().toDate();
    const replacing = await this.replacedToken(command);
    replacing?.revoke(now);

    const lifetime = this.lifetime;
    const cap = this.maxSpendableTokens;
    const secret = generatePairingTokenSecret();
    const token = HostPairingTokenEntity.mint({
      ownerUserId: command.userId,
      intendedName: command.name,
      prefix: secret.prefix,
      tokenHash: secret.hash,
      createdFromIp: command.createdFromIp,
      expiresAt: Time.fromDate(now).add(lifetime).toDate(),
      issuedVerified: issuance.ownerEmailVerified,
    });

    const minted = await this.tokens.insertWithinCap(token, { cap, now, replacing });
    if (!minted) {
      throw new HostTooManyPairingTokensError({
        detail: `You already hold ${cap} unspent pairing tokens. Pair a machine with one, or wait for them to expire; each expires ${Math.ceil(lifetime.toMinutes())} minutes after it is created.`,
      });
    }

    return {
      token,
      installCommand: this.release.installCommandFor(secret.secret, command.userId),
      installScriptSha256: this.release.installScriptSha256,
      agentPrompt: this.release.agentPromptFor(secret.secret, command.userId),
    };
  }

  /** Short-lived on purpose: why is on `pairingTokenTtlSeconds` in hosts.config.ts. */
  private get lifetime(): Duration {
    return Duration.seconds(this.configService.getOrThrow('hosts.pairingTokenTtlSeconds'));
  }

  /** A handful, not a drawer: why is on `maxUnspentPairingTokens` in hosts.config.ts. */
  private get maxSpendableTokens(): number {
    return this.configService.getOrThrow<number>('hosts.maxUnspentPairingTokens');
  }

  /** The caller's own token this mint replaces; missing is an error, not a plain mint. */
  private async replacedToken(
    command: MintPairingTokenCommand,
  ): Promise<HostPairingTokenEntity | undefined> {
    if (!command.replaces) return undefined;
    const found = await this.tokens.findOneById(command.scope, command.replaces);
    return requireFound(found, HostPairingTokenNotFoundError, {
      detail: `No pairing token with id ${command.replaces}`,
    });
  }
}
