import { utilityModelResponseSchema } from '@oppenheimer/api-contracts/bots';
import { createZodDto } from 'nestjs-zod';

/** What a workspace's session titles run on: null is automatic, or the provider's default model. */
export class UtilityModelResponseDto extends createZodDto(utilityModelResponseSchema) {}
