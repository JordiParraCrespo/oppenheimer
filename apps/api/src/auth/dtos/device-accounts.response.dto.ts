import { ApiProperty } from '@nestjs/swagger';

export class DeviceAccountWorkspaceResponseDto {
  @ApiProperty()
  name!: string;

  @ApiProperty()
  slug!: string;
}

/** One account signed in on this device. Never its session token. */
export class DeviceAccountResponseDto {
  @ApiProperty({ format: 'uuid' })
  userId!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  email!: string;

  @ApiProperty({ type: String, nullable: true })
  image!: string | null;

  @ApiProperty({ type: DeviceAccountWorkspaceResponseDto, nullable: true })
  workspace!: DeviceAccountWorkspaceResponseDto | null;

  @ApiProperty({
    description:
      'The account a request without the `X-Oppenheimer-Account` header acts as (the main session cookie’s).',
  })
  isDefault!: boolean;

  @ApiProperty({
    description:
      'Its session on this device has expired: listed so it can be signed in again; naming it answers AUTH_003.',
  })
  sessionExpired!: boolean;
}

export class DeviceAccountsResponseDto {
  @ApiProperty({ type: [DeviceAccountResponseDto] })
  accounts!: DeviceAccountResponseDto[];
}
