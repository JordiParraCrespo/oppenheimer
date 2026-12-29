import { Inject, Injectable } from '@nestjs/common';
import type { AccessScope } from '@oppenheimer/backend-authz';
import type { BotProvider } from '@oppenheimer/shared';
import { MODEL_PROVIDER_CREDENTIAL_REPOSITORY } from '../../bots.di-tokens';
import type { ModelProviderCredentialRepositoryPort } from '../../database/model-provider-credential.repository.port';
import { providerForNewBot } from '../../domain/creation/bot-creation.policy';

/**
 * The provider a new bot starts on: the one named, else the workspace's
 * default (`defaultBotProvider`: the provider it marked, else one it has a
 * key for). A model named without a provider keeps Anthropic, the provider
 * the default has always been for it.
 */
@Injectable()
export class NewBotProviderResolver {
  constructor(
    @Inject(MODEL_PROVIDER_CREDENTIAL_REPOSITORY)
    private readonly credentials: Pick<ModelProviderCredentialRepositoryPort, 'defaultProvider'>,
  ) {}

  async providerFor(
    scope: AccessScope,
    named: BotProvider | undefined,
    model: string | null | undefined,
  ): Promise<BotProvider> {
    if (named) return named;
    if (model) return providerForNewBot([]);
    return this.credentials.defaultProvider(scope);
  }
}
