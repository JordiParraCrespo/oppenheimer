import { Injectable } from '@nestjs/common';
import type { ResponseMapper } from '@oppenheimer/backend-ddd';
import { MODEL_PROVIDERS, type ModelProvider } from '@oppenheimer/shared';
import { ModelProviderCredentialEntity } from '../domain/model-access/model-provider-credential.entity';
import { defaultBotProvider } from '../domain/model-access/model-provider-default.policy';
import { keysInStoredOrder } from '../domain/model-access/model-provider-key-order.policy';
import {
  ModelProviderCredentialResponseDto,
  ModelProviderKeyResponseDto,
} from './model-provider-credential.response.dto';

@Injectable()
export class ModelProviderCredentialResponseMapper
  implements ResponseMapper<ModelProviderCredentialEntity, ModelProviderCredentialResponseDto>
{
  /**
   * What the console may know of a key: that it is there, its last characters,
   * when, and whether new bots start on it. Never the key. `isDefault` is the
   * resolved default (`defaultBotProvider`), never the stored mark: the list
   * passes it, and a key read on its own is resolved as the only one.
   */
  toResponse(
    entity: ModelProviderCredentialEntity,
    isDefault = defaultBotProvider([entity]) === entity.provider,
  ): ModelProviderCredentialResponseDto {
    return this.toProviderResponse([entity], isDefault);
  }

  /**
   * Every provider, the speech-only ones after the bots', in catalog order, each with the
   * workspace's stored keys when it has any and as "no key" when it has none. Exactly one is
   * the default: the provider a new bot starts on (`defaultBotProvider`).
   */
  toResponseList(
    credentials: readonly ModelProviderCredentialEntity[],
  ): ModelProviderCredentialResponseDto[] {
    const byProvider = new Map<ModelProvider, ModelProviderCredentialEntity[]>();
    for (const row of credentials) {
      byProvider.set(row.provider, [...(byProvider.get(row.provider) ?? []), row]);
    }
    const fallback = defaultBotProvider(credentials);
    return MODEL_PROVIDERS.map((provider) => {
      const keys = byProvider.get(provider);
      const isDefault = provider === fallback;
      return keys
        ? this.toProviderResponse(keys, isDefault)
        : this.toMissingResponse(provider, isDefault);
    });
  }

  /** A provider's stored keys, in their stored order; the provider's own fields read off the first. */
  private toProviderResponse(
    keys: readonly ModelProviderCredentialEntity[],
    isDefault: boolean,
  ): ModelProviderCredentialResponseDto {
    const ordered = keysInStoredOrder(keys);
    const first = ordered[0];
    const dto = new ModelProviderCredentialResponseDto();
    dto.provider = first.provider;
    dto.configured = true;
    dto.keyHint = first.keyHint;
    dto.updatedAt = first.updatedAt.toISOString();
    dto.isDefault = isDefault;
    dto.keys = ordered.map((key) => this.toKeyResponse(key));
    return dto;
  }

  private toKeyResponse(entity: ModelProviderCredentialEntity): ModelProviderKeyResponseDto {
    const dto = new ModelProviderKeyResponseDto();
    dto.id = entity.id;
    dto.keyHint = entity.keyHint;
    dto.spentAt = entity.spentAt?.toISOString() ?? null;
    dto.updatedAt = entity.updatedAt.toISOString();
    return dto;
  }

  /** A provider with no key stored. */
  private toMissingResponse(
    provider: ModelProvider,
    isDefault: boolean,
  ): ModelProviderCredentialResponseDto {
    const dto = new ModelProviderCredentialResponseDto();
    dto.provider = provider;
    dto.configured = false;
    dto.keyHint = null;
    dto.updatedAt = null;
    dto.isDefault = isDefault;
    dto.keys = [];
    return dto;
  }
}
