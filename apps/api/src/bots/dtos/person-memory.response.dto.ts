import { ApiProperty } from '@nestjs/swagger';
import { PaginatedResponseDto } from '@oppenheimer/backend-core';
import { PERSON_FACTS_PAGE_DEFAULT } from '@oppenheimer/shared';
import { BotMemoryFactResponseDto } from './bot-memory-fact.response.dto';

export class PersonAboutResponseDto {
  @ApiProperty({
    example: 'I am Jordi. I work from Barcelona and like short answers.',
    description: 'What the person wrote about themselves; empty when nothing was written.',
  })
  about!: string;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'When it was last saved; null when it never was.',
  })
  updatedAt!: string | null;
}

export class PersonFactPageMetaDto {
  @ApiProperty({ description: 'Facts per page, as asked for.', example: PERSON_FACTS_PAGE_DEFAULT })
  limit!: number;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'Send it back as `cursor` for the older facts after this page. Null on the last page.',
  })
  nextCursor!: string | null;

  @ApiProperty({
    type: 'integer',
    description: 'How many facts about you your bots keep in all, on every page alike.',
    example: 12,
  })
  total!: number;
}

/** One page of the facts about the person that any of their bots keeps, newest first. */
export class PersonFactPageResponseDto extends PaginatedResponseDto(
  BotMemoryFactResponseDto,
  PersonFactPageMetaDto,
) {}
