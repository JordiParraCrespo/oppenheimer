import { ApiProperty } from '@nestjs/swagger';
import {
  HOST_PREFERENCE_NAMES,
  HOST_PREFERENCE_SWITCHES,
  HOST_RELEASE_CHANNELS,
  type HostPreferenceName,
  type HostPreferenceSwitch,
  type HostReleaseChannel,
} from '@oppenheimer/shared/protocol';

/** A host's preferences as they are in effect on it. */
export class HostPreferencesResponseDto {
  @ApiProperty({ description: '`default`, `off`, or minutes or hours (`90m`, `4h`).' })
  idleStop!: string;

  @ApiProperty({ enum: HOST_PREFERENCE_SWITCHES })
  agentUpdates!: HostPreferenceSwitch;

  @ApiProperty({ enum: HOST_PREFERENCE_SWITCHES })
  whatsapp!: HostPreferenceSwitch;

  @ApiProperty({ enum: HOST_PREFERENCE_SWITCHES })
  telegram!: HostPreferenceSwitch;

  @ApiProperty({ description: '`default`, `full`, or pixels from 160 to 4096.' })
  deviceScreenWidth!: string;

  @ApiProperty({ enum: HOST_RELEASE_CHANNELS })
  releaseChannel!: HostReleaseChannel;

  @ApiProperty({
    enum: HOST_PREFERENCE_NAMES,
    isArray: true,
    description: 'Set by the runner’s environment on the host; this API cannot change them.',
  })
  pinned!: HostPreferenceName[];

  @ApiProperty({
    description: 'Whether the runner is restarting to apply the change this answers.',
  })
  restarting!: boolean;
}
