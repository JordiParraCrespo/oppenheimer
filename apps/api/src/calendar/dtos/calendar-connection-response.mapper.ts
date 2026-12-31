import { Injectable } from '@nestjs/common';
import type { ResponseMapper } from '@oppenheimer/backend-ddd';
import type { StartedGoogleConnection } from '../commands/start-google-calendar-connection/start-google-calendar-connection.command-handler';
import type { CalendarConnectionEntity } from '../domain/calendar-connection.entity';
import {
  GoogleCalendarConnectionResponseDto,
  GoogleCalendarConnectStartResponseDto,
} from './google-calendar-connection.response.dto';

@Injectable()
export class CalendarConnectionResponseMapper
  implements ResponseMapper<CalendarConnectionEntity, GoogleCalendarConnectionResponseDto>
{
  /** Never the token: the account, its state and its colour. */
  toResponse(entity: CalendarConnectionEntity): GoogleCalendarConnectionResponseDto {
    const dto = new GoogleCalendarConnectionResponseDto();
    dto.id = entity.id;
    dto.accountEmail = entity.accountEmail;
    dto.status = entity.status;
    dto.colorIndex = entity.colorIndex;
    dto.connectedAt = entity.createdAt.toISOString();
    return dto;
  }

  /** Where the person consents, and until when its state can be used. */
  toStartResponse(started: StartedGoogleConnection): GoogleCalendarConnectStartResponseDto {
    const dto = new GoogleCalendarConnectStartResponseDto();
    dto.url = started.url;
    dto.expiresAt = started.expiresAt.toISOString();
    return dto;
  }
}
