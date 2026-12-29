import { Injectable } from '@nestjs/common';
import type { KeysetPage } from '@oppenheimer/backend-ddd';
import type { MailSendEntity } from '../domain/mail-send.entity';
import { encodeScheduledMailCursor } from '../domain/scheduled-mail-cursor.policy';
import {
  type ScheduledMailPageResponseDto,
  ScheduledMailResponseDto,
} from './scheduled-mail.response.dto';

@Injectable()
export class MailSendResponseMapper {
  /** A scheduled send as Settings lists it; only one still waiting has a time. */
  toScheduledResponse(entity: MailSendEntity): ScheduledMailResponseDto {
    const dto = new ScheduledMailResponseDto();
    dto.id = entity.id;
    dto.accountEmail = entity.accountEmail;
    dto.recipients = entity.recipients;
    dto.subject = entity.subject;
    dto.scheduledFor = (entity.scheduledFor ?? entity.createdAt).toISOString();
    dto.botId = entity.botId;
    return dto;
  }

  /** A page of Settings' list, with the cursor of the later sends. */
  toScheduledPageResponse(
    page: KeysetPage<MailSendEntity>,
    limit: number,
  ): ScheduledMailPageResponseDto {
    return {
      data: page.items.map((send) => this.toScheduledResponse(send)),
      meta: { limit, nextCursor: page.next ? encodeScheduledMailCursor(page.next) : null },
    };
  }
}
