import { Injectable } from '@nestjs/common';
import type { ResponseMapper } from '@oppenheimer/backend-ddd';
import { type BotFormField } from '@oppenheimer/shared';
import { BotFormEntity } from '../domain/questions/bot-form.entity';
import {
  BotFormFieldResponseDto,
  BotFormResponseDto,
  BotPendingFormResponseDto,
} from './bot-form.response.dto';

/** One field as the response carries it: every kind's keys, null where its kind has none. */
function toFieldResponse(field: BotFormField): BotFormFieldResponseDto {
  const dto = new BotFormFieldResponseDto();
  dto.id = field.id;
  dto.kind = field.kind;
  dto.label = field.label;
  dto.placeholder = field.placeholder;
  dto.required = field.required;
  dto.default = field.default;
  dto.min = field.kind === 'number' ? field.min : null;
  dto.max = field.kind === 'number' ? field.max : null;
  dto.options = field.kind === 'select' ? [...field.options] : null;
  return dto;
}

@Injectable()
export class BotFormResponseMapper implements ResponseMapper<BotFormEntity, BotFormResponseDto> {
  toResponse(entity: BotFormEntity): BotFormResponseDto {
    const dto = new BotFormResponseDto();
    dto.id = entity.id;
    dto.turnId = entity.turnId;
    dto.title = entity.spec.title;
    dto.description = entity.spec.description;
    dto.submitLabel = entity.spec.submitLabel;
    dto.fields = entity.spec.fields.map(toFieldResponse);
    dto.status = entity.status;
    dto.values = entity.values ? { ...entity.values } : null;
    dto.note = entity.note;
    dto.decidedAt = entity.decidedAt?.toISOString() ?? null;
    dto.createdAt = entity.createdAt.toISOString();
    return dto;
  }

  /** `GET /bots/:id/form`: the waiting form, or null. */
  toPendingResponse(entity: BotFormEntity | null): BotPendingFormResponseDto {
    const dto = new BotPendingFormResponseDto();
    dto.form = entity ? this.toResponse(entity) : null;
    return dto;
  }
}
