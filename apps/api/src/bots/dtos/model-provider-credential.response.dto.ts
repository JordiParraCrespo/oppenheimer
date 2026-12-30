import {
  modelProviderCredentialResponseSchema,
  modelProviderKeyResponseSchema,
} from '@oppenheimer/api-contracts/bots';
import { createZodDto } from 'nestjs-zod';

/** One of a provider's keys as the console sees it: its last characters, never the key. */
export class ModelProviderKeyResponseDto extends createZodDto(modelProviderKeyResponseSchema) {}

/** One provider's keys as the console sees them: whether there are any, never what they are. */
export class ModelProviderCredentialResponseDto extends createZodDto(
  modelProviderCredentialResponseSchema,
) {}
