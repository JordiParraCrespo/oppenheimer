import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ListPageResponseDto } from '../../config/list-page.dto';
import { HostResponseDto } from './host.response.dto';

export class PairingTokenResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({
    description: 'The name the machine will adopt when it registers with this token.',
    example: 'Dev box',
  })
  name!: string;

  @ApiProperty({
    description: 'Non-secret display prefix. The secret is shown once, in the install command.',
    example: 'opr_reg_a1b2c3',
  })
  prefix!: string;

  @ApiPropertyOptional({
    nullable: true,
    type: String,
    description:
      'Where the token was minted from. Behind a proxy this is the real client only once TRUST_PROXY names the hop count.',
  })
  createdFromIp!: string | null;

  @ApiPropertyOptional({
    nullable: true,
    type: String,
    description: 'Where it was spent from — a different fact from where it was minted.',
  })
  redeemedFromIp!: string | null;

  @ApiProperty()
  expiresAt!: Date;

  @ApiPropertyOptional({ nullable: true, type: Date })
  revokedAt!: Date | null;

  @ApiPropertyOptional({ nullable: true, type: Date })
  redeemedAt!: Date | null;

  @ApiPropertyOptional({
    nullable: true,
    type: String,
    format: 'uuid',
    description: 'The host this token created.',
  })
  redeemedHostId!: string | null;

  @ApiProperty()
  createdAt!: Date;
}

/**
 * Returned only by `POST /v1/hosts/pairing`. This is the single moment the
 * secret exists outside the caller's hands: it is embedded in the install
 * command and only its digest is stored, so nothing can recover it afterwards.
 * The command and the prompt come from deploy-owned configuration; why is on
 * `RunnerReleaseConfig`.
 */
export class MintedPairingTokenResponseDto extends PairingTokenResponseDto {
  @ApiProperty({
    description: 'The one-line command that installs and registers the runner on the machine.',
    example:
      "curl --proto '=https' --tlsv1.2 -fsSL https://get.oppenheimer.dev/install.sh | OPPENHEIMER_REGISTRATION_TOKEN=opr_reg_… sh -s -- --url https://app.oppenheimer.dev",
  })
  installCommand!: string;

  @ApiPropertyOptional({
    nullable: true,
    type: String,
    description:
      'SHA-256 of the installer the command downloads, hex, for anyone who reads the script before running it. Null when the deployment did not publish one.',
  })
  installScriptSha256!: string | null;

  @ApiProperty({
    description:
      'The same instruction phrased for a coding agent already running on the machine, for someone who would rather paste it there.',
  })
  agentPrompt!: string;
}

/**
 * `GET /v1/hosts/pairing/{id}`: the token, and the host it paired once a runner
 * has spent it. Add host polls this while it listens for the machine.
 */
export class PairingTokenStatusResponseDto extends PairingTokenResponseDto {
  @ApiPropertyOptional({
    nullable: true,
    type: () => HostResponseDto,
    description:
      'The host this token paired, as the hosts list shows it. Null until a runner spends the token.',
  })
  host!: HostResponseDto | null;
}

/** One page of a person’s pairing tokens, newest first. */
export class PairingTokenPageResponseDto extends ListPageResponseDto(PairingTokenResponseDto) {}
