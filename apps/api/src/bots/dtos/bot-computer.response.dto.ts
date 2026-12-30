import { ApiProperty } from '@nestjs/swagger';
import type { BotComputerJobState, BotComputerState } from '@oppenheimer/shared';
import { BOT_COMPUTER_JOB_STATES } from '@oppenheimer/shared/protocol';

export class BotComputerEntryDto {
  @ApiProperty({ description: 'Relative to the home, `/`-separated; a folder’s ends in `/`.' })
  path!: string;

  @ApiProperty({ description: 'A file’s size; 0 for a folder.' })
  bytes!: number;

  @ApiProperty({ format: 'date-time' })
  modifiedAt!: string;
}

export class BotComputerJobDto {
  @ApiProperty({ example: 'j0123456789ab' })
  id!: string;

  @ApiProperty({ description: 'What the bot called it.' })
  name!: string;

  @ApiProperty({ description: 'The command line it runs, as the bot gave it.' })
  command!: string;

  @ApiProperty({ enum: BOT_COMPUTER_JOB_STATES })
  state!: BotComputerJobState;

  @ApiProperty({ format: 'date-time' })
  startedAt!: string;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  endedAt!: string | null;

  @ApiProperty({ type: Number, nullable: true })
  exitCode!: number | null;

  @ApiProperty({ description: 'Why it ended the way it did, when the host said; else empty.' })
  reason!: string;
}

export class BotComputerResponseDto {
  @ApiProperty({
    enum: ['listed', 'not_on_host', 'not_laid_out', 'host_offline', 'not_supported'],
    description:
      '`not_on_host`: the bot’s turns do not run on a host. `not_laid_out`: its home is made on its first turn there. `host_offline`, `not_supported` (a runner from before this read): the host could not be asked. Only `listed` carries entries and jobs.',
  })
  state!: BotComputerState;

  @ApiProperty({ type: String, format: 'uuid', nullable: true, description: 'The home host.' })
  hostId!: string | null;

  @ApiProperty({ type: [BotComputerEntryDto] })
  entries!: BotComputerEntryDto[];

  @ApiProperty({ description: 'More entries than the list carries were left out.' })
  truncated!: boolean;

  @ApiProperty({ type: [BotComputerJobDto], description: 'Newest first.' })
  jobs!: BotComputerJobDto[];
}

export class BotComputerFileResponseDto {
  @ApiProperty({ description: 'Empty for a file that is not text.' })
  text!: string;

  @ApiProperty({ description: 'The whole file’s size.' })
  bytes!: number;

  @ApiProperty({ description: 'The text is a part: the start of a file, the end of a log.' })
  truncated!: boolean;

  @ApiProperty()
  binary!: boolean;
}
