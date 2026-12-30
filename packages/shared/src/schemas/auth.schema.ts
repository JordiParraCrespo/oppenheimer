import { z } from 'zod';

import { PASSWORD_LEGACY_MIN_LENGTH, PASSWORD_MIN_LENGTH } from '../constants/index.js';

/**
 * Signing in keeps the old minimum on purpose. `PASSWORD_MIN_LENGTH` governs
 * passwords being *set*; an account created before it still holds an
 * eight-character one, and refusing to submit it would lock its owner out of
 * the very reset flow that would fix it.
 */
export const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(PASSWORD_LEGACY_MIN_LENGTH),
});

export const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(PASSWORD_MIN_LENGTH),
  firstName: z.string().trim().min(1),
  lastName: z.string().trim().min(1),
});

export const forgotPasswordSchema = z.object({
  email: z.string().email(),
});

export const resetPasswordSchema = z.object({
  token: z.string().min(1),
  password: z.string().min(PASSWORD_MIN_LENGTH),
});

/**
 * What a reset form asks for: the token rides in the link, so only the two
 * password fields are typed. A `refine` states its own message, so the
 * mismatch's is passed in translated; the schemas here carry none.
 */
export function newPasswordSchema(mismatch: string) {
  return resetPasswordSchema
    .pick({ password: true })
    .extend({ confirmPassword: z.string().min(PASSWORD_LEGACY_MIN_LENGTH) })
    .refine((values) => values.password === values.confirmPassword, {
      path: ['confirmPassword'],
      message: mismatch,
    });
}

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(PASSWORD_MIN_LENGTH),
});

export type LoginDto = z.infer<typeof loginSchema>;
export type RegisterDto = z.infer<typeof registerSchema>;
export type ForgotPasswordDto = z.infer<typeof forgotPasswordSchema>;
export type ResetPasswordDto = z.infer<typeof resetPasswordSchema>;
export type ChangePasswordDto = z.infer<typeof changePasswordSchema>;
export type NewPasswordValues = z.infer<ReturnType<typeof newPasswordSchema>>;
