import { Injectable } from '@nestjs/common';
import type { ResponseMapper } from '@oppenheimer/backend-ddd';
import type { CalendarConnectionEntity } from '../domain/calendar-connection.entity';
import { GoogleCalendarConnectionResponseDto } from './google-calendar-connection.response.dto';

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
}
