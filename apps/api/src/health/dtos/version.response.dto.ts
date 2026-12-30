import { versionResponseSchema } from '@oppenheimer/api-contracts/health';
import { createZodDto } from 'nestjs-zod';

export class VersionResponseDto extends createZodDto(versionResponseSchema) {}
