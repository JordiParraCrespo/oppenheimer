import {
  installationPageResponseSchema,
  installationResponseSchema,
} from '@oppenheimer/api-contracts/github';
import { createZodDto } from 'nestjs-zod';

export class InstallationResponseDto extends createZodDto(installationResponseSchema) {}

/** One page of a workspace’s GitHub installations, newest first. */
export class InstallationPageResponseDto extends createZodDto(installationPageResponseSchema) {}
