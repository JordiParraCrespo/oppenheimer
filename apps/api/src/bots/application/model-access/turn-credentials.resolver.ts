import { Inject, Injectable, Logger } from '@nestjs/common';
import { loggedError } from '@oppenheimer/backend-core';
import {
  type BotTurnFailure,
  MODEL_PROVIDER_CATALOG,
  type ModelProvider,
  type OrganizationId,
} from '@oppenheimer/shared';
import { MODEL_PROVIDER_CREDENTIAL_REPOSITORY, PROVIDER_KEY_SEALER } from '../../bots.di-tokens';
import type { ModelProviderCredentialRepositoryPort } from '../../database/model-provider-credential.repository.port';
import type { ModelProviderCredentialEntity } from '../../domain/model-access/model-provider-credential.entity';
import { hasCreditLeft } from '../../domain/model-access/model-provider-key-order.policy';
import type { ProviderKeySealerPort } from '../../infrastructure/provider-key-sealer.port';
import { BotProviderKeyMissingError } from '../bot-errors.factory';
import { ChatgptCredentialResolver } from './chatgpt-credential.resolver';
import type { TurnCredential, TurnCredentialsPort } from './turn-credentials.port';

type CredentialSource = (organizationId: OrganizationId, now: Date) => Promise<TurnCredential>;

/**
 * Each provider's way to the credential a turn runs on, declared once: a
 * provider added to `MODEL_PROVIDERS` does not compile until it names one here.
 * A key is the provider's first stored key that is not spent, opened
 * (`keysInTurnOrder`), passing over one sealed under a key this server no
 * longer has; a sign-in (ChatGPT) is its own resolver, which refreshes the
 * token it holds. A call refused for credit reports it
 * (`spent`), which marks the key and hands out the next.
 */
@Injectable()
export class TurnCredentialsResolver implements TurnCredentialsPort {
  private readonly logger = new Logger(TurnCredentialsResolver.name);
  private readonly sources: Readonly<Record<ModelProvider, CredentialSource>>;

  constructor(
    @Inject(MODEL_PROVIDER_CREDENTIAL_REPOSITORY)
    private readonly credentials: ModelProviderCredentialRepositoryPort,
    @Inject(PROVIDER_KEY_SEALER) private readonly sealer: ProviderKeySealerPort,
    chatgpt: ChatgptCredentialResolver,
  ) {
    const key =
      (provider: ModelProvider): CredentialSource =>
      (organizationId) =>
        this.keyFor(organizationId, provider);
    this.sources = {
      anthropic: key('anthropic'),
      glm: key('glm'),
      openai: key('openai'),
      chatgpt: (organizationId, now) => chatgpt.turnCredential(organizationId, now),
      xai: key('xai'),
      gemini: key('gemini'),
      deepseek: key('deepseek'),
      groq: key('groq'),
      elevenlabs: key('elevenlabs'),
      google_places: key('google_places'),
    };
  }

  forTurn(
    organizationId: OrganizationId,
    provider: ModelProvider,
    now: Date,
  ): Promise<TurnCredential> {
    return this.sources[provider](organizationId, now);
  }

  async has(organizationId: OrganizationId, provider: ModelProvider): Promise<boolean> {
    if (!this.sealer.isConfigured()) return false;
    return (await this.credentials.findForRun(organizationId, provider)).isSome();
  }

  async spent(
    organizationId: OrganizationId,
    provider: ModelProvider,
    used: TurnCredential,
    now: Date,
  ): Promise<TurnCredential | null> {
    const stored = await this.storedKey(organizationId, provider, used);
    if (!stored) return null;
    await this.credentials.markSpent(stored, now);
    const keys = await this.credentials.findAllForRun(organizationId, provider);
    return this.firstOpened(keys.filter((key) => hasCreditLeft(key) && key.id !== stored.id));
  }

  async keyLeftAfter(
    organizationId: OrganizationId,
    provider: ModelProvider,
    failure: BotTurnFailure | null | undefined,
  ): Promise<boolean> {
    if (failure !== 'usage_limit') return false;
    if (MODEL_PROVIDER_CATALOG[provider].auth !== 'api_key') return false;
    if (!this.sealer.isConfigured()) return false;
    const keys = await this.credentials.findAllForRun(organizationId, provider);
    return this.firstOpened(keys.filter(hasCreditLeft)) !== null;
  }

  async worked(
    organizationId: OrganizationId,
    provider: ModelProvider,
    used: TurnCredential,
  ): Promise<void> {
    const stored = await this.storedKey(organizationId, provider, used);
    if (stored?.spentAt) await this.credentials.clearSpent(stored);
  }

  /**
   * The stored key `used` was opened from, while it still holds that secret; null for a
   * sign-in, a key replaced since, or one this server can no longer open.
   */
  private async storedKey(
    organizationId: OrganizationId,
    provider: ModelProvider,
    used: TurnCredential,
  ): Promise<ModelProviderCredentialEntity | null> {
    if (!used.keyId || !this.sealer.isConfigured()) return null;
    const keys = await this.credentials.findAllForRun(organizationId, provider);
    const stored = keys.find((key) => key.id === used.keyId);
    return stored && this.opened(stored)?.apiKey === used.apiKey ? stored : null;
  }

  private async keyFor(
    organizationId: OrganizationId,
    provider: ModelProvider,
  ): Promise<TurnCredential> {
    const keys = await this.credentials.findAllForRun(organizationId, provider);
    if (keys.length === 0 || !this.sealer.isConfigured()) throw new BotProviderKeyMissingError();
    const credential = this.firstOpened(keys);
    if (credential) return credential;
    throw new BotProviderKeyMissingError({
      detail: 'The stored key cannot be read. Store it again in Settings → Model providers.',
    });
  }

  private firstOpened(keys: readonly ModelProviderCredentialEntity[]): TurnCredential | null {
    for (const key of keys) {
      const credential = this.opened(key);
      if (credential) return credential;
    }
    return null;
  }

  /** Null for a key sealed under one this server no longer has: the owner has to store it again. */
  private opened(stored: ModelProviderCredentialEntity): TurnCredential | null {
    try {
      return { apiKey: this.sealer.open(stored.sealedKey), keyId: stored.id };
    } catch (error) {
      this.logger.warn({
        message: 'A model provider key could not be opened; it must be stored again',
        organizationId: stored.organizationId,
        provider: stored.provider,
        keyId: stored.id,
        reason: loggedError(error),
      });
      return null;
    }
  }
}
