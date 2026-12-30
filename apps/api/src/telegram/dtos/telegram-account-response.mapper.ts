import { Injectable } from '@nestjs/common';
import type { ResponseMapper } from '@oppenheimer/backend-ddd';
import type { OpenedTelegramOwnerLink } from '../commands/open-telegram-owner-link/open-telegram-owner-link.command';
import type { TelegramAccountEntity } from '../domain/telegram-account.entity';
import { TelegramAccountResponseDto } from './telegram-account.response.dto';
import { TelegramOwnerLinkResponseDto } from './telegram-owner-link.response.dto';

@Injectable()
export class TelegramAccountResponseMapper
  implements ResponseMapper<TelegramAccountEntity, TelegramAccountResponseDto>
{
  /** `hostOnline` is the link's, read now. */
  toResponse(entity: TelegramAccountEntity, hostOnline = false): TelegramAccountResponseDto {
    const dto = new TelegramAccountResponseDto();
    dto.id = entity.id;
    dto.hostId = entity.hostId;
    dto.label = entity.label;
    dto.status = entity.status;
    dto.hostOnline = hostOnline;
    dto.botId = entity.botId;
    dto.username = entity.username;
    dto.displayName = entity.displayName;
    dto.statusReason = entity.statusReason;
    dto.answeringBotId = entity.answeringBotId;
    dto.ownerLinked = entity.ownerTelegramId !== null;
    dto.linkedAt = entity.createdAt.toISOString();
    return dto;
  }

  /** The open link as its owner gets it, the only answer that carries the code. */
  toOwnerLinkResponse(link: OpenedTelegramOwnerLink): TelegramOwnerLinkResponseDto {
    const dto = new TelegramOwnerLinkResponseDto();
    dto.url = link.url;
    dto.expiresAt = link.expiresAt.toISOString();
    return dto;
  }
}
