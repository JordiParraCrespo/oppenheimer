import {
  cloudAgentProviderStatusSchema,
  cloudAgentStatusResponseSchema,
} from '@oppenheimer/api-contracts/cloud-agents';
import { createZodDto } from 'nestjs-zod';

/** One vendor, and whether the caller can launch on it. */
export class CloudAgentProviderStatusDto extends createZodDto(cloudAgentProviderStatusSchema) {}

/** `GET /cloud-agents/status`: what the console shows Cloud agents from. */
export class CloudAgentStatusResponseDto extends createZodDto(cloudAgentStatusResponseSchema) {}
