import { ApiProperty } from '@nestjs/swagger';
import { HOST_FINDING_STATUSES, type HostFindingStatus } from '@oppenheimer/shared/protocol';

/** One thing the runner looked at on its host. */
export class HostFindingResponseDto {
  @ApiProperty({ example: 'disk', description: 'What was looked at, in a word or two.' })
  check!: string;

  @ApiProperty({
    enum: HOST_FINDING_STATUSES,
    description: '`fail` keeps the host from being used or loses something; `warn` does not yet.',
  })
  status!: HostFindingStatus;

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'DOCTOR_033',
    description: 'Names the problem for good, whatever its words; null when the check is `ok`.',
  })
  code!: string | null;

  @ApiProperty({ description: 'One sentence, in the runner’s English.' })
  says!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'What to do about it, or that there is nothing to do; null when the check is `ok`.',
  })
  fix!: string | null;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'When it began or happened; null when the runner gives no time.',
  })
  since!: string | null;
}

/** What a host's runner found on it, in the order a person would put things right. */
export class HostDiagnosisResponseDto {
  @ApiProperty({ type: [HostFindingResponseDto] })
  findings!: HostFindingResponseDto[];
}
