import {
  adminSessionPageResponseSchema,
  adminSessionResponseSchema,
  adminSuccessResponseSchema,
  adminUserListResponseSchema,
  adminUserResponseSchema,
} from '@oppenheimer/api-contracts/admin';
import { createZodDto } from 'nestjs-zod';

export class AdminUserResponseDto extends createZodDto(adminUserResponseSchema) {}

export class AdminUserListResponseDto extends createZodDto(adminUserListResponseSchema) {}

export class AdminSessionResponseDto extends createZodDto(adminSessionResponseSchema) {}

export class AdminSuccessResponseDto extends createZodDto(adminSuccessResponseSchema) {}

/** One page of an account’s live sessions, newest sign-in first. */
export class AdminSessionPageResponseDto extends createZodDto(adminSessionPageResponseSchema) {}
