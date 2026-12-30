import { instantSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';

export const userResponseSchema = z
  .object({
    id: z.string(),
    email: z.string(),
    firstName: z.string(),
    lastName: z.string(),
    role: z.string(),
    isActive: z.boolean(),
    emailVerified: z.boolean(),
    createdAt: instantSchema,
    updatedAt: instantSchema,
  })
  .meta({ id: 'UserResponseDto' });
