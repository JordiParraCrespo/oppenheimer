import {
  hostDiagnosisResponseSchema,
  hostFindingResponseSchema,
} from '@oppenheimer/api-contracts/hosts';
import { createZodDto } from 'nestjs-zod';

/** One thing the runner looked at on its host. */
export class HostFindingResponseDto extends createZodDto(hostFindingResponseSchema) {}

/** What a host's runner found on it, in the order a person would put things right. */
export class HostDiagnosisResponseDto extends createZodDto(hostDiagnosisResponseSchema) {}
