import { ApiProperty } from '@nestjs/swagger';
import type { BotSkillFinding, BotSkillScanVerdict, BotSkillTrust } from '@oppenheimer/shared';
import { BotSkillFindingResponseDto } from './bot-skill-finding.response.dto';

/** Where an installed skill came from, and what the scan found when it was installed. */
export class BotSkillOriginResponseDto {
  @ApiProperty({ enum: ['github', 'clawhub', 'upload'] })
  kind!: 'github' | 'clawhub' | 'upload';

  @ApiProperty({ description: 'The commit, or `sha256:<hex>` of a ClawHub bundle or an upload.' })
  revision!: string;

  @ApiProperty({ type: String, nullable: true, description: '`owner/name`, for GitHub.' })
  repository!: string | null;

  @ApiProperty({ type: String, nullable: true, description: 'The folder in the repository.' })
  path!: string | null;

  @ApiProperty({ type: String, nullable: true, description: 'The branch or tag as given.' })
  ref!: string | null;

  @ApiProperty({ type: String, nullable: true, enum: ['skills.sh'] })
  foundVia!: 'skills.sh' | null;

  @ApiProperty({ type: String, nullable: true, description: '`owner/slug`, for ClawHub.' })
  package!: string | null;

  @ApiProperty({ type: String, nullable: true })
  version!: string | null;

  @ApiProperty({ type: String, nullable: true })
  sourceUrl!: string | null;

  @ApiProperty({ type: String, nullable: true, description: 'The uploaded file’s name.' })
  fileName!: string | null;

  @ApiProperty({ enum: ['trusted', 'community'] })
  trust!: BotSkillTrust;

  @ApiProperty({ enum: ['safe', 'caution', 'dangerous'] })
  verdict!: BotSkillScanVerdict;

  @ApiProperty({ type: [BotSkillFindingResponseDto] })
  findings!: BotSkillFinding[];

  @ApiProperty({ description: 'Installed with Install anyway, accepting its findings.' })
  acceptedFindings!: boolean;

  @ApiProperty({ type: String, format: 'date-time' })
  installedAt!: string;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  checkedAt!: string | null;
}
