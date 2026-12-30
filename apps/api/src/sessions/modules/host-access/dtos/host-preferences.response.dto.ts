import { hostPreferencesResponseSchema } from '@oppenheimer/api-contracts/sessions';
import { createZodDto } from 'nestjs-zod';

/** A host's preferences as they are in effect on it. */
export class HostPreferencesResponseDto extends createZodDto(hostPreferencesResponseSchema) {}
