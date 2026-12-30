import {
  userSessionPageResponseSchema,
  userSessionResponseSchema,
} from '@oppenheimer/api-contracts/profile';
import { createZodDto } from 'nestjs-zod';

/**
 * One signed-in device. The session token itself is never exposed — it is a
 * bearer credential, and listing your own devices must not hand out the means
 * to impersonate them.
 *
 * Only devices reach this shape: the sessions minted for API tokens and OAuth
 * clients are marked `delegated` and filtered out by `SessionRepository`.
 */
export class UserSessionResponseDto extends createZodDto(userSessionResponseSchema) {}

/** One page of a person’s devices, newest sign-in first. */
export class UserSessionPageResponseDto extends createZodDto(userSessionPageResponseSchema) {}
