import { Injectable } from '@nestjs/common';
import type { ResponseMapper } from '@oppenheimer/backend-ddd';
import { BotPermissionRuleEntity } from '../domain/approvals/bot-permission-rule.entity';
import { BotPermissionRuleDto } from './bot-permissions.response.dto';

@Injectable()
export class BotPermissionRuleResponseMapper
  implements ResponseMapper<BotPermissionRuleEntity, BotPermissionRuleDto>
{
  toResponse(entity: BotPermissionRuleEntity): BotPermissionRuleDto {
    const dto = new BotPermissionRuleDto();
    dto.id = entity.id;
    dto.effect = entity.effect;
    dto.text = entity.text;
    dto.createdAt = entity.createdAt.toISOString();
    return dto;
  }
}
