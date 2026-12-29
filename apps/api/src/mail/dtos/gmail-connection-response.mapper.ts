import { Injectable } from '@nestjs/common';
import type { GmailConnectionEntity } from '../domain/gmail-connection.entity';
import { GmailConnectionResponseDto, GmailWatchResponseDto } from './gmail-connection.response.dto';

@Injectable()
export class GmailConnectionResponseMapper {
  /** Never the token: the account, its name, its state and how the poll last read it. */
  toResponse(entity: GmailConnectionEntity, now: Date): GmailConnectionResponseDto {
    const dto = new GmailConnectionResponseDto();
    dto.id = entity.id;
    dto.accountEmail = entity.accountEmail;
    dto.label = entity.label;
    dto.status = entity.status;
    dto.disconnectedAt = entity.disconnectedAt?.toISOString() ?? null;
    dto.connectedAt = entity.createdAt.toISOString();
    const check = entity.watchCheck;
    dto.watch = Object.assign(new GmailWatchResponseDto(), {
      state: entity.watchStateAt(now),
      checkedAt: check?.checkedAt?.toISOString() ?? null,
      failedAt: check?.failedAt?.toISOString() ?? null,
      failure: check?.failure ?? null,
      historyResetAt: check?.historyResetAt?.toISOString() ?? null,
    });
    return dto;
  }
}
