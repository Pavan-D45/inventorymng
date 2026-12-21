/**
 * Shapes of the auth requests. zod checks them before any logic runs.
 * "Parse, don't validate": after parsing, the data has the right type.
 */
import { z } from 'zod';

export const loginBody = z.object({
  login: z.string().trim().min(1, 'Login is required').max(100),
  // No minimum here: a login attempt is not the place to judge password rules.
  password: z.string().min(1, 'Password is required').max(200),
});

export const changePasswordBody = z
  .object({
    currentPassword: z.string().min(1, 'Current password is required').max(200),
    newPassword: z
      .string()
      .min(8, 'New password must be at least 8 characters')
      // argon2 handles long inputs, but an upper bound stops abuse.
      .max(128, 'New password must be at most 128 characters'),
  })
  .refine((b) => b.newPassword !== b.currentPassword, {
    path: ['newPassword'],
    message: 'New password must be different from the current one',
  });

export type LoginBody = z.infer<typeof loginBody>;
export type ChangePasswordBody = z.infer<typeof changePasswordBody>;
