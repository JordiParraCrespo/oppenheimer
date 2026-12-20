import { ApiProperty } from '@nestjs/swagger';

/** A file an installed skill brought with it, by path and size. */
export class BotSkillFileResponseDto {
  @ApiProperty({ example: 'scripts/fill.py' })
  path!: string;

  @ApiProperty({ description: 'Bytes, as UTF-8.' })
  size!: number;
}
