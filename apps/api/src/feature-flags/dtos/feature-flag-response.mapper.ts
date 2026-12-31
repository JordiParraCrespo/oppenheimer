import { Injectable } from '@nestjs/common';
import { toPageMeta } from '@oppenheimer/backend-core';
import type { Paginated, ResponseMapper } from '@oppenheimer/backend-ddd';
import type { FlagDefinition, FlagEvaluation } from '@oppenheimer/shared/feature-flags';
import type { FlagChangeRecord } from '../database/flag-change.repository.port';
import type { FeatureFlagEntity } from '../domain/feature-flag.entity';
import { bucketUnitNameOf, isFlagExpired } from '../domain/feature-flag.policy';
import {
  FeatureFlagConfigResponseDto,
  FeatureFlagResponseDto,
  FlagEvaluationResponseDto,
} from './feature-flag.response.dto';
import {
  FlagChangeResponseDto,
  type PaginatedFlagChangesResponseDto,
} from './flag-change.response.dto';

@Injectable()
export class FeatureFlagResponseMapper
  implements ResponseMapper<FeatureFlagEntity, FeatureFlagConfigResponseDto>
{
  toResponse(entity: FeatureFlagEntity): FeatureFlagConfigResponseDto {
    const dto = new FeatureFlagConfigResponseDto();
    dto.enabled = entity.enabled;
    dto.rules = entity.rules;
    dto.fallthrough = entity.fallthrough;
    dto.updatedBy = entity.updatedBy;
    dto.updatedAt = entity.updatedAt.toISOString();
    return dto;
  }

  /** A catalog flag joined to its targeting; whether it is expired is as of `readAt`. */
  toFlagResponse(
    key: string,
    definition: FlagDefinition,
    entity: FeatureFlagEntity | undefined,
    readAt: Date,
  ): FeatureFlagResponseDto {
    const dto = new FeatureFlagResponseDto();
    dto.key = key;
    dto.description = definition.description;
    dto.kind = definition.kind;
    dto.owner = definition.owner;
    dto.type = definition.type;
    dto.variants = definition.type === 'variant' ? [...definition.variants] : [];
    dto.defaultValue = definition.defaultValue;
    dto.client = definition.client;
    dto.bucketBy = bucketUnitNameOf(definition);
    dto.expiresAt = definition.expiresAt ?? null;
    dto.expired = isFlagExpired(definition, readAt);
    dto.config = entity ? this.toResponse(entity) : null;
    return dto;
  }

  toEvaluationResponse(evaluation: FlagEvaluation): FlagEvaluationResponseDto {
    const dto = new FlagEvaluationResponseDto();
    dto.key = evaluation.key;
    dto.value = evaluation.value;
    dto.reason = evaluation.reason;
    if (evaluation.ruleId) dto.ruleId = evaluation.ruleId;
    return dto;
  }

  toChangeResponse(change: FlagChangeRecord): FlagChangeResponseDto {
    const dto = new FlagChangeResponseDto();
    dto.id = change.id;
    dto.subjectType = change.subjectType;
    dto.subjectKey = change.subjectKey;
    dto.action = change.action;
    dto.actorId = change.actorId;
    dto.comment = change.comment;
    dto.before = change.before;
    dto.after = change.after;
    dto.createdAt = change.createdAt.toISOString();
    return dto;
  }

  toChangePageResponse(page: Paginated<FlagChangeRecord>): PaginatedFlagChangesResponseDto {
    return {
      data: page.data.map((change) => this.toChangeResponse(change)),
      meta: toPageMeta(page),
    };
  }
}
