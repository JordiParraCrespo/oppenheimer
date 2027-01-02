import { Injectable } from '@nestjs/common';
import type { ResponseMapper } from '@oppenheimer/backend-ddd';
import { BotToolPermissionEntity } from '../domain/approvals/bot-tool-permission.entity';
import type { BotPermissionsView } from '../domain/approvals/bot-tool-permission.policy';
import {
  type BotPermissionRuleDto,
  BotPermissionsResponseDto,
  BotToolGrantDto,
  BotToolGroupPermissionDto,
  BotToolPermissionDto,
} from './bot-permissions.response.dto';

@Injectable()
export class BotToolPermissionResponseMapper
  implements ResponseMapper<BotToolPermissionEntity, BotToolGrantDto>
{
  /** A grant as Settings lists it; only rows with a subject are grants. */
  toResponse(entity: BotToolPermissionEntity): BotToolGrantDto {
    const dto = new BotToolGrantDto();
    dto.id = entity.id;
    dto.tool = entity.tool;
    dto.subjectKind = entity.subject?.kind ?? '';
    dto.subjectLabel = entity.subject?.label ?? '';
    dto.createdAt = entity.createdAt.toISOString();
    return dto;
  }

  /** Settings → Permissions as one response; the rules as their own mapper writes them. */
  toPermissionsResponse(
    view: BotPermissionsView,
    rules: BotPermissionRuleDto[],
  ): BotPermissionsResponseDto {
    const dto = new BotPermissionsResponseDto();
    dto.preset = view.preset;
    dto.groups = view.groups.map((row) => Object.assign(new BotToolGroupPermissionDto(), row));
    dto.tools = view.rows.map((row) => Object.assign(new BotToolPermissionDto(), row));
    dto.grants = view.grants.map((grant) => this.toResponse(grant));
    dto.rules = rules;
    return dto;
  }
}
