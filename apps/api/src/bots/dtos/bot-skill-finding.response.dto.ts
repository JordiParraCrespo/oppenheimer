import { ApiProperty } from '@nestjs/swagger';
import type { BotSkillFindingSeverity } from '@oppenheimer/shared';

/** One thing the scan found, where, and the line it matched (secrets masked). */
export class BotSkillFindingResponseDto {
  @ApiProperty({ example: 'pipe-to-shell' })
  rule!: string;

  @ApiProperty({ enum: ['critical', 'high', 'medium', 'low'] })
  severity!: BotSkillFindingSeverity;

  @ApiProperty({ description: 'The file, `SKILL.md` for the skill itself.' })
  file!: string;

  @ApiProperty({ description: '1-based; 0 for a finding about the whole file.' })
  line!: number;

  @ApiProperty()
  excerpt!: string;
}
