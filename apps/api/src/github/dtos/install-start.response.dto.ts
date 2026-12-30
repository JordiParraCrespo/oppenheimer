import { installStartResponseSchema } from '@oppenheimer/api-contracts/github';
import { createZodDto } from 'nestjs-zod';

export class InstallStartResponseDto extends createZodDto(installStartResponseSchema) {}
