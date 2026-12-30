import { ApiProperty } from '@nestjs/swagger';
import { PaginatedResponseDto } from '@oppenheimer/backend-core';
import { SCHEDULED_MAIL_PAGE_DEFAULT } from '@oppenheimer/shared';

/** A message a bot will send from the caller's Gmail at a time, still waiting. */
export class ScheduledMailResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ description: 'The account it goes from.' })
  accountEmail!: string;

  @ApiProperty({ type: [String], description: 'To, cc and bcc, as the card showed them.' })
  recipients!: string[];

  @ApiProperty()
  subject!: string;

  @ApiProperty({ type: String, format: 'date-time', description: 'When it goes.' })
  scheduledFor!: string;

  @ApiProperty({
    nullable: true,
    type: String,
    format: 'uuid',
    description: 'The bot that scheduled it; null once that bot is deleted.',
  })
  botId!: string | null;
}

export class ScheduledMailPageMetaDto {
  @ApiProperty({
    description: 'Sends per page, as asked for.',
    example: SCHEDULED_MAIL_PAGE_DEFAULT,
  })
  limit!: number;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'Send it back as `cursor` for the later sends after this page. Null on the last page.',
  })
  nextCursor!: string | null;
}

/** One page of the caller's scheduled mail, soonest first. */
export class ScheduledMailPageResponseDto extends PaginatedResponseDto(
  ScheduledMailResponseDto,
  ScheduledMailPageMetaDto,
) {}
