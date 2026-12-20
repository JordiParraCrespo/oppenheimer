import { ApiProperty } from '@nestjs/swagger';
import type { BotSkillFinding, BotSkillScanVerdict, BotSkillTrust } from '@oppenheimer/shared';
import { BotSkillFileResponseDto } from './bot-skill-file.response.dto';
import { BotSkillFindingResponseDto } from './bot-skill-finding.response.dto';

/** A skill read from its source and scanned, before it is installed. */
export class BotSkillInstallPreviewResponseDto {
  @ApiProperty({
    description: 'Its name from the front matter, made a command; editable before install.',
  })
  name!: string;

  @ApiProperty({ description: 'Its description as written; may be over the 280 a skill keeps.' })
  description!: string;

  @ApiProperty()
  body!: string;

  @ApiProperty()
  userInvocable!: boolean;

  @ApiProperty()
  modelInvocable!: boolean;

  @ApiProperty({ type: [BotSkillFileResponseDto], description: 'Every file but SKILL.md.' })
  files!: BotSkillFileResponseDto[];

  @ApiProperty({ enum: ['github', 'clawhub', 'upload'] })
  kind!: 'github' | 'clawhub' | 'upload';

  @ApiProperty({ description: 'What to send back to install exactly this.' })
  revision!: string;

  @ApiProperty({ type: String, nullable: true })
  repository!: string | null;

  @ApiProperty({ type: String, nullable: true })
  path!: string | null;

  @ApiProperty({ enum: ['trusted', 'community'] })
  trust!: BotSkillTrust;

  @ApiProperty({ enum: ['safe', 'caution', 'dangerous'] })
  verdict!: BotSkillScanVerdict;

  @ApiProperty({ type: [BotSkillFindingResponseDto] })
  findings!: BotSkillFinding[];

  @ApiProperty({ description: 'Installing it needs Install anyway (`acceptFindings`).' })
  needsAcceptance!: boolean;
}
