import { currentCredentialResponseSchema } from '@oppenheimer/api-contracts/api-tokens';
import { createZodDto } from 'nestjs-zod';

export class CurrentCredentialResponseDto extends createZodDto(currentCredentialResponseSchema) {}
