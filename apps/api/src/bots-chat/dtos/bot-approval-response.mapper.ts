import { Injectable } from '@nestjs/common';
import type { KeysetPage, ResponseMapper } from '@oppenheimer/backend-ddd';
import { type BotApprovalStatus } from '@oppenheimer/shared';
import type { ListPage } from '../../config/list-page';
import { toListPageResponse } from '../../config/list-page.dto';
import type { NamedBotApproval } from '../database/bot-approval.repository.port';
import { BotApprovalEntity } from '../domain/approvals/bot-approval.entity';
import { botApprovalListCursor } from '../domain/messages/bot-list-cursor.policy';
import {
  type BotApprovalPageResponseDto,
  BotApprovalResponseDto,
} from './bot-approval.response.dto';
import type { WorkspaceBotApprovalPageResponseDto } from './workspace-bot-approval.response.dto';
import { WorkspaceBotApprovalResponseDto } from './workspace-bot-approval.response.dto';

@Injectable()
export class BotApprovalResponseMapper
  implements ResponseMapper<BotApprovalEntity, BotApprovalResponseDto>
{
  toResponse(entity: BotApprovalEntity): BotApprovalResponseDto {
    const dto = new BotApprovalResponseDto();
    dto.id = entity.id;
    dto.turnId = entity.turnId;
    dto.tool = entity.tool;
    dto.input = entity.input;
    dto.summary = entity.summary;
    dto.status = entity.status;
    dto.result = entity.result;
    dto.note = entity.note;
    dto.subjectKind = entity.subject?.kind ?? null;
    dto.subjectLabel = entity.subject?.label ?? null;
    dto.sharesOutside = entity.sharesOutside;
    dto.reviewNote = entity.reviewNote;
    dto.reviewCause = entity.reviewCause;
    dto.reaches = entity.reaches;
    dto.availableDecisions = entity.availableDecisions;
    dto.reach = entity.reach;
    dto.decidedByUserId = entity.decidedByUserId;
    dto.decidedAt = entity.decidedAt?.toISOString() ?? null;
    dto.createdAt = entity.createdAt.toISOString();
    return dto;
  }

  /** A page of a bot's cards, its cursor issued for the status it was read in. */
  toPageResponse(
    page: KeysetPage<BotApprovalEntity>,
    status: BotApprovalStatus | undefined,
    limit: number,
  ): BotApprovalPageResponseDto {
    return {
      data: page.items.map((approval) => this.toResponse(approval)),
      meta: {
        limit,
        nextCursor: page.next ? botApprovalListCursor.encode(status, page.next) : null,
      },
    };
  }

  /** The card read across the workspace's bots, with the name of the bot that asked. */
  toWorkspaceResponse(entity: BotApprovalEntity, botName: string): WorkspaceBotApprovalResponseDto {
    const dto = Object.assign(new WorkspaceBotApprovalResponseDto(), this.toResponse(entity));
    dto.botId = entity.botId;
    dto.botName = botName;
    dto.sessionId = entity.sessionId;
    return dto;
  }

  toWorkspacePageResponse(
    page: ListPage<NamedBotApproval>,
    status: BotApprovalStatus,
    limit: number,
  ): WorkspaceBotApprovalPageResponseDto {
    return toListPageResponse(
      page,
      limit,
      (after) => botApprovalListCursor.encode(status, after),
      ({ approval, botName }) => this.toWorkspaceResponse(approval, botName),
    );
  }
}
