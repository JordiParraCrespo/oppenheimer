import { Inject, Injectable, Logger } from '@nestjs/common';
import type { CredentialsTokenMessage } from '@oppenheimer/shared/protocol';
import type { CredentialOwnerPort } from '../../auth/application/credential-owner.port';
import { CREDENTIAL_OWNER } from '../../auth/auth.di-tokens';
import type { RepositoryAccessPort } from '../../github/application/repositories/repository-access.port';
import { REPOSITORY_ACCESS } from '../../github/github.di-tokens';
import type { HostKeyPort } from '../../hosts/application/credentials/host-key.port';
import { HOST_KEY } from '../../hosts/hosts.di-tokens';
import type { RunnerLink } from '../../links/application/link-registry.port';
import type { SessionLookupPort } from '../../sessions/application/session-lookup.port';
import { SESSION_LOOKUP } from '../../sessions/sessions.di-tokens';

/**
 * `credentials.token` → `credentials.grant`: the runner asks on the link for one
 * session repository's installation token, because the link is the only channel
 * already authenticated per host (`product/design/foundations/protocol.md`).
 *
 * Before minting: the session and checkout exist and are live, the session runs on
 * **this** link's host, the named repository is the checkout's, and the session's
 * starter may still act. The token is minted live, never cached, so a repository
 * removed from the installation stops on the next ask, and sealed to the host's
 * key, so the relay holds it in the clear only while this runs.
 *
 * A refusal is a `command.failed` with the ask's `requestId` and the catalog code,
 * which the runner's credential helper turns into git's "I have none".
 */
@Injectable()
export class CredentialsProcessor {
  private readonly logger = new Logger(CredentialsProcessor.name);

  constructor(
    @Inject(SESSION_LOOKUP)
    private readonly sessions: SessionLookupPort,
    @Inject(REPOSITORY_ACCESS)
    private readonly repositories: RepositoryAccessPort,
    @Inject(HOST_KEY)
    private readonly keys: HostKeyPort,
    @Inject(CREDENTIAL_OWNER)
    private readonly owners: CredentialOwnerPort,
  ) {}

  async onToken(link: RunnerLink, ask: CredentialsTokenMessage): Promise<void> {
    const target = await this.sessions.findCredentialTarget(ask.sessionId, ask.checkoutId);
    if (!target || target.hostId !== link.hostId || !target.live) {
      this.refuse(link, ask, 'SESSIONS_001', 'no such live checkout on this host');
      return;
    }
    if (target.githubRepoId !== ask.githubRepoId) {
      this.refuse(link, ask, 'SESSIONS_001', "the repository is not this checkout's");
      return;
    }
    // A token is minted for the person who started the session; a banned or
    // deactivated one gets none, the same rule every credential of theirs
    // follows. (The host's own owner is refused at the link: its handshake
    // and every heartbeat ask.) Read per ask, never cached.
    if (!(await this.owners.findActiveOwner(target.createdByUserId))) {
      this.refuse(link, ask, 'TOKEN_003', 'the session owner may not act');
      return;
    }
    // The key is read before a token is minted, so a host with none costs no mint.
    if (!(await this.keys.publicKeyOf(link.hostId))) {
      this.refuse(link, ask, 'HOSTS_001', 'host key unavailable');
      return;
    }
    try {
      const minted = await this.repositories.mintRepositoryToken(
        target.installationId,
        target.githubRepoId,
      );
      const sealed = await this.keys.sealFor(link.hostId, Buffer.from(minted.token, 'utf8'));
      if (!sealed) {
        this.refuse(link, ask, 'HOSTS_001', 'host key unavailable');
        return;
      }
      link.send({
        type: 'credentials.grant',
        requestId: ask.requestId,
        sessionId: ask.sessionId,
        checkoutId: ask.checkoutId,
        sealed,
        expiresAt: minted.expiresAt.toISOString(),
      });
    } catch (error) {
      const code = codeOf(error) ?? 'GITHUB_002';
      this.logger.warn({
        message: 'installation token could not be minted',
        hostId: link.hostId,
        code,
      });
      this.refuse(link, ask, code, 'the installation token could not be minted');
    }
  }

  private refuse(
    link: RunnerLink,
    ask: CredentialsTokenMessage,
    code: string,
    detail: string,
  ): void {
    link.send({ type: 'command.failed', commandId: ask.requestId, code, detail });
  }
}

function codeOf(error: unknown): string | null {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' && code.length > 0 && code.length <= 32 ? code : null;
}
