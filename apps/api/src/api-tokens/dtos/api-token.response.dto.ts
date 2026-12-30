import {
  apiTokenPageResponseSchema,
  apiTokenResponseSchema,
  createdApiTokenResponseSchema,
} from '@oppenheimer/api-contracts/api-tokens';
import { createZodDto } from 'nestjs-zod';

export class ApiTokenResponseDto extends createZodDto(apiTokenResponseSchema) {}

/**
 * Returned only by `POST /v1/tokens`. This is the single moment the secret
 * exists outside the caller's hands — it is not recoverable afterwards.
 */
export class CreatedApiTokenResponseDto extends createZodDto(createdApiTokenResponseSchema) {}

/** One page of a person’s API tokens, newest first. */
export class ApiTokenPageResponseDto extends createZodDto(apiTokenPageResponseSchema) {}
