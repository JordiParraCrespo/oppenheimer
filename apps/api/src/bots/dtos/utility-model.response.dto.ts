import { ApiProperty } from '@nestjs/swagger';
import {
  BOT_PROVIDERS,
  type BotProvider,
  UTILITY_MODEL_CHOICES,
  type UtilityModelChoice,
} from '@oppenheimer/shared';

/** What a workspace's titles and briefs run on: null is automatic, or the provider's default model. */
export class UtilityModelResponseDto {
  @ApiProperty({ enum: UTILITY_MODEL_CHOICES, nullable: true, type: String })
  provider!: UtilityModelChoice | null;

  @ApiProperty({ nullable: true, type: String })
  model!: string | null;

  @ApiProperty({
    enum: BOT_PROVIDERS,
    isArray: true,
    description: 'The bot providers the workspace holds a credential for.',
  })
  available!: BotProvider[];

  @ApiProperty({
    description: 'Whether the server has a model of its own: what automatic runs on.',
  })
  server!: boolean;
}
