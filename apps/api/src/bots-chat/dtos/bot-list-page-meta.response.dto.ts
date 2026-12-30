import { ApiProperty } from '@nestjs/swagger';

/** Where one page of a bot's approvals or follow-ups stands in the walk. */
export class BotListPageMetaDto {
  @ApiProperty({ description: 'Rows per page, as asked for.', example: 50 })
  limit!: number;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'Send it back as `cursor`, with the same `status`, for the page after this one. Null on the last page.',
  })
  nextCursor!: string | null;
}
