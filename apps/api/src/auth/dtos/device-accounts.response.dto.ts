import {
  deviceAccountResponseSchema,
  deviceAccountsResponseSchema,
  deviceAccountWorkspaceResponseSchema,
} from '@oppenheimer/api-contracts/auth';
import { createZodDto } from 'nestjs-zod';

export class DeviceAccountWorkspaceResponseDto extends createZodDto(
  deviceAccountWorkspaceResponseSchema,
) {}

/** One account signed in on this device. Never its session token. */
export class DeviceAccountResponseDto extends createZodDto(deviceAccountResponseSchema) {}

export class DeviceAccountsResponseDto extends createZodDto(deviceAccountsResponseSchema) {}
