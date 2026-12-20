import { ApiProperty } from '@nestjs/swagger';
import { BotSkillFileResponseDto } from './bot-skill-file.response.dto';

/** A file an installed skill brought, with its text. */
export class BotSkillFileContentResponseDto extends BotSkillFileResponseDto {
  @ApiProperty()
  content!: string;
}
