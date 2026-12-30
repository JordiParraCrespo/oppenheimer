import { Injectable } from '@nestjs/common';
import type { ListPage } from '../../../../config/list-page';
import { toListPageResponse } from '../../../../config/list-page.dto';
import { botNoticeCursor } from '../application/notices/bot-notice-cursor.policy';
import type { NamedBotNotice } from '../database/bot-notice.repository.port';
import { BotNoticeEntity } from '../domain/notices/bot-notice.entity';
import type { WorkspaceBotNoticePageResponseDto } from './workspace-bot-notice.response.dto';
import { WorkspaceBotNoticeResponseDto } from './workspace-bot-notice.response.dto';

@Injectable()
export class BotNoticeResponseMapper {
  /** A notice as the Inbox reads it: the line, whose bot by name, and when it came. */
  toWorkspaceResponse(entity: BotNoticeEntity, botName: string): WorkspaceBotNoticeResponseDto {
    const dto = new WorkspaceBotNoticeResponseDto();
    dto.id = entity.id;
    dto.botId = entity.botId;
    dto.botName = botName;
    dto.text = entity.text;
    dto.at = entity.updatedAt.toISOString();
    return dto;
  }

  toWorkspacePageResponse(
    page: ListPage<NamedBotNotice>,
    limit: number,
  ): WorkspaceBotNoticePageResponseDto {
    return toListPageResponse(page, limit, botNoticeCursor.encode, ({ notice, botName }) =>
      this.toWorkspaceResponse(notice, botName),
    );
  }
}
