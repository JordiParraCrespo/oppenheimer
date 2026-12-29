import { Injectable } from '@nestjs/common';
import { type BotFollowUpStatus } from '@oppenheimer/shared';
import type { BotFollowUpPage } from '../database/bot-follow-up.repository.port';
import { BotFollowUpEntity } from '../domain/follow-ups/bot-follow-up.entity';
import { botFollowUpListCursor } from '../domain/messages/bot-list-cursor.policy';
import {
  type BotFollowUpPageResponseDto,
  BotFollowUpResponseDto,
} from './bot-follow-up.response.dto';

@Injectable()
export class BotFollowUpResponseMapper {
  toResponse(entity: BotFollowUpEntity): BotFollowUpResponseDto {
    const dto = new BotFollowUpResponseDto();
    dto.id = entity.id;
    dto.target = entity.target;
    dto.condition = entity.condition;
    dto.notify = entity.notify;
    dto.status = entity.status;
    dto.looks = entity.looks;
    dto.nextCheckAt = entity.nextCheckAt?.toISOString() ?? null;
    dto.deadlineAt = entity.deadlineAt.toISOString();
    dto.lastCheckedAt = entity.lastCheckedAt?.toISOString() ?? null;
    dto.lastOutcome = entity.lastOutcome;
    dto.lastVerifiedState = entity.lastVerifiedState;
    dto.lastVerifiedAt = entity.lastVerifiedAt?.toISOString() ?? null;
    dto.evidence = entity.evidence;
    dto.createdAt = entity.createdAt.toISOString();
    dto.endedAt = entity.endedAt?.toISOString() ?? null;
    return dto;
  }

  /** A page of the walk, its cursor issued for the status it was read in. */
  toPageResponse(
    page: BotFollowUpPage,
    status: BotFollowUpStatus | undefined,
    limit: number,
  ): BotFollowUpPageResponseDto {
    return {
      data: page.items.map((followUp) => this.toResponse(followUp)),
      meta: {
        limit,
        nextCursor: page.next ? botFollowUpListCursor.encode(status, page.next) : null,
        total: page.total,
      },
    };
  }
}
