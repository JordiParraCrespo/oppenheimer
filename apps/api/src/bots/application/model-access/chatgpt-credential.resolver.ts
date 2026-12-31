import { Inject, Injectable, Logger } from '@nestjs/common';
import { acquireLock, CacheService, cacheKey } from '@oppenheimer/backend-cache';
import { lastFourOf, type OrganizationId, type UserId } from '@oppenheimer/shared';
import {
  CHATGPT_AUTH,
  MODEL_PROVIDER_CREDENTIAL_REPOSITORY,
  PROVIDER_KEY_SEALER,
} from '../../bots.di-tokens';
import type { ModelProviderCredentialRepositoryPort } from '../../database/model-provider-credential.repository.port';
import { isChatgptTokenFresh } from '../../domain/model-access/chatgpt-login.policy';
import { ModelProviderCredentialEntity } from '../../domain/model-access/model-provider-credential.entity';
import {
  type ChatgptAuthPort,
  ChatgptAuthRefusedError,
  type ChatgptTokens,
} from '../../infrastructure/chatgpt-auth.port';
import type { ProviderKeySealerPort } from '../../infrastructure/provider-key-sealer.port';
import { BotChatgptRefreshingError, BotProviderKeyMissingError } from '../bot-errors.factory';
import { chatgptSecretOf, chatgptTokensOf } from './chatgpt-sign-in.factory';
import type { TurnCredential } from './turn-credentials.port';

/**
 * How long another replica is kept from refreshing the same sign-in: longer
 * than a refresh takes (one call, ten seconds at most), and released as soon
 * as it ends.
 */
const REFRESH_LOCK_SECONDS = 30;

function credentialOf({ accessToken, accountId }: ChatgptTokens): TurnCredential {
  return { apiKey: accessToken, accountId };
}

/**
 * A workspace's ChatGPT sign-in: stored as a model provider credential whose
 * sealed secret is the sign-in's tokens rather than a key, and refreshed by the
 * worker when a turn finds the access token about to lapse.
 *
 * ChatGPT rotates the refresh token on every use, so one refresh runs per
 * workspace at a time. Turns on this replica that need it while it runs wait
 * for that refresh and take its answer; a turn on another replica finds the
 * lock held and, unless the token stored by then is fresh, fails at once with
 * `BOTS_021` rather than sleeping on a guess. The write is conditional on the
 * secret that was read, so a new sign-in landing first is never overwritten;
 * a refresh ChatGPT refuses removes the sign-in the same way, and the turn
 * fails with `BOTS_013`, which tells the person to sign in again.
 */
@Injectable()
export class ChatgptCredentialResolver {
  private readonly logger = new Logger(ChatgptCredentialResolver.name);
  /** The refresh running on this replica, per workspace, for the turns that ask while it runs. */
  private readonly refreshing = new Map<string, Promise<TurnCredential>>();

  constructor(
    @Inject(CHATGPT_AUTH) private readonly auth: ChatgptAuthPort,
    @Inject(PROVIDER_KEY_SEALER) private readonly sealer: ProviderKeySealerPort,
    @Inject(MODEL_PROVIDER_CREDENTIAL_REPOSITORY)
    private readonly credentials: ModelProviderCredentialRepositoryPort,
    private readonly cache: CacheService,
  ) {}

  /** Stores a finished sign-in for the workspace, replacing whatever ChatGPT credential was there. */
  async connect(
    organizationId: OrganizationId,
    userId: UserId,
    tokens: ChatgptTokens,
  ): Promise<string> {
    const credential = ModelProviderCredentialEntity.createNew({
      organizationId,
      provider: 'chatgpt',
      sealedKey: this.sealer.seal(chatgptSecretOf(tokens)),
      keyHint: lastFourOf(tokens.accountId),
      updatedByUserId: userId,
    });
    await this.credentials.put(credential);
    return credential.id;
  }

  /** What a turn of a bot in `organizationId` runs on, refreshed first when it is about to lapse. */
  async turnCredential(organizationId: OrganizationId, now: Date): Promise<TurnCredential> {
    const tokens = this.tokensOf(await this.read(organizationId));
    if (isChatgptTokenFresh(tokens.expiresAt, now)) return credentialOf(tokens);

    const running = this.refreshing.get(organizationId);
    if (running) return running;
    const refresh = this.refreshOnce(organizationId, now).finally(() =>
      this.refreshing.delete(organizationId),
    );
    this.refreshing.set(organizationId, refresh);
    return refresh;
  }

  /** The one refresh across replicas, or the token another replica's refresh already stored. */
  private async refreshOnce(organizationId: OrganizationId, now: Date): Promise<TurnCredential> {
    const lock = await acquireLock(
      this.cache,
      cacheKey('bots:chatgpt:refresh', organizationId),
      REFRESH_LOCK_SECONDS,
    );
    try {
      // Read again either way: a refresh that ended since the first read has
      // spent that refresh token, and presenting it twice can end the sign-in.
      const credential = await this.read(organizationId);
      const tokens = this.tokensOf(credential);
      if (isChatgptTokenFresh(tokens.expiresAt, now)) return credentialOf(tokens);
      if (!lock) throw new BotChatgptRefreshingError();
      return await this.refresh(credential, tokens);
    } finally {
      await lock?.release();
    }
  }

  private async refresh(
    credential: ModelProviderCredentialEntity,
    tokens: ChatgptTokens,
  ): Promise<TurnCredential> {
    let next: ChatgptTokens;
    try {
      next = await this.auth.refresh(tokens.refreshToken);
    } catch (error) {
      if (!(error instanceof ChatgptAuthRefusedError)) throw error;
      const removed = await this.credentials.deleteIfUnchanged(credential);
      this.logger.warn({
        message: 'ChatGPT refused to refresh a sign-in; the workspace must sign in again',
        organizationId: credential.organizationId,
        removed,
      });
      if (!removed) return credentialOf(this.tokensOf(await this.read(credential.organizationId)));
      throw new BotProviderKeyMissingError({
        detail: 'The ChatGPT sign-in has lapsed. Sign in again in Settings → Model providers.',
        cause: error,
      });
    }
    const stored = await this.credentials.replaceSecretIfUnchanged(
      credential,
      this.sealer.seal(chatgptSecretOf(next)),
      lastFourOf(next.accountId),
    );
    // A new sign-in landed while this one refreshed: the workspace's choice wins.
    return credentialOf(stored ? next : this.tokensOf(await this.read(credential.organizationId)));
  }

  private async read(organizationId: OrganizationId): Promise<ModelProviderCredentialEntity> {
    const stored = await this.credentials.findForRun(organizationId, 'chatgpt');
    if (stored.isNone() || !this.sealer.isConfigured()) {
      throw new BotProviderKeyMissingError();
    }
    return stored.unwrap();
  }

  /** A secret that does not open to tokens (sealed under a replaced key, written by hand) is no sign-in. */
  private tokensOf(credential: ModelProviderCredentialEntity): ChatgptTokens {
    let tokens: ChatgptTokens | null = null;
    let cause: unknown;
    try {
      tokens = chatgptTokensOf(this.sealer.open(credential.sealedKey));
    } catch (error) {
      cause = error;
    }
    if (!tokens) {
      throw new BotProviderKeyMissingError({
        detail:
          'The stored ChatGPT sign-in cannot be read. Sign in again in Settings → Model providers.',
        cause,
      });
    }
    return tokens;
  }
}
