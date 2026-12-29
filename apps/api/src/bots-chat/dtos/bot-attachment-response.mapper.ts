import { Injectable } from '@nestjs/common';
import type { ResponseMapper } from '@oppenheimer/backend-ddd';
import { BotAttachmentEntity } from '../domain/messages/bot-attachment.entity';
import { BotAttachmentResponseDto } from './bot-attachment.response.dto';

@Injectable()
export class BotAttachmentResponseMapper
  implements ResponseMapper<BotAttachmentEntity, BotAttachmentResponseDto>
{
  toResponse(entity: BotAttachmentEntity): BotAttachmentResponseDto {
    return Object.assign(new BotAttachmentResponseDto(), entity.toMessageAttachment());
  }
}
