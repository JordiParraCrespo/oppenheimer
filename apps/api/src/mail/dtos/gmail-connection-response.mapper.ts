import { Injectable } from '@nestjs/common';
import type { StartedGmailConnection } from '../commands/start-gmail-connection/start-gmail-connection.command-handler';
import type { GmailConnectionView } from '../queries/find-gmail-connection/find-gmail-connection.query';
import {
  GmailConnectionResponseDto,
  GmailConnectStartResponseDto,
  GmailWatchResponseDto,
} from './gmail-connection.response.dto';

@Injectable()
export class GmailConnectionResponseMapper {
  /** Never the token: the account, its name, its state and how the poll last read it. */
  toResponse({ connection: entity, readAt }: GmailConnectionView): GmailConnectionResponseDto {
    const dto = new GmailConnectionResponseDto();
    dto.id = entity.id;
    dto.accountEmail = entity.accountEmail;
    dto.label = entity.label;
    dto.status = entity.status;
    dto.disconnectedAt = entity.disconnectedAt?.toISOString() ?? null;
    dto.connectedAt = entity.createdAt.toISOString();
    const check = entity.watchCheck;
    dto.watch = Object.assign(new GmailWatchResponseDto(), {
      state: entity.watchStateAt(readAt),
      checkedAt: check?.checkedAt?.toISOString() ?? null,
      failedAt: check?.failedAt?.toISOString() ?? null,
      failure: check?.failure ?? null,
      historyResetAt: check?.historyResetAt?.toISOString() ?? null,
    });
    return dto;
  }

  /** Where the person consents, and until when its state can be used. */
  toStartResponse(started: StartedGmailConnection): GmailConnectStartResponseDto {
    const dto = new GmailConnectStartResponseDto();
    dto.url = started.url;
    dto.expiresAt = started.expiresAt.toISOString();
    return dto;
  }
}
