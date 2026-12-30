import { hostPageResponseSchema, hostResponseSchema } from '@oppenheimer/api-contracts/hosts';
import { createZodDto } from 'nestjs-zod';

export class HostResponseDto extends createZodDto(hostResponseSchema) {}

/** One page of the hosts a person reaches, newest first. */
export class HostPageResponseDto extends createZodDto(hostPageResponseSchema) {}
