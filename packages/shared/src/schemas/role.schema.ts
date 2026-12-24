import { z } from 'zod';
import { roleConditionProblems } from '../permissions/conditions.js';
import { instantSchema, uuidSchema } from './scalars.js';

/**
 * A single CASL rule on a role. `action` and `subject` are free-form so admins
 * can author permissions for any resource; `conditions` enables resource
 * scoping (values may contain `${user.id}`-style placeholders).
 */
export const permissionSchema = z.object({
  action: z.string().min(1),
  subject: z.string().min(1),
  conditions: z.record(z.string(), z.unknown()).optional(),
  fields: z.array(z.string().min(1)).optional(),
  inverted: z.boolean().optional(),
  reason: z.string().optional(),
});

/**
 * A rule as a role is written with it: conditions the permission engine cannot
 * evaluate are refused, since it would ignore them and a deny would deny
 * nothing. {@link permissionSchema} stays the shape a role is read with, so one
 * saved before this check can still be read and corrected.
 */
export const permissionInputSchema = permissionSchema.extend({
  conditions: z
    .record(z.string(), z.unknown())
    .superRefine((conditions, ctx) => {
      for (const { path, message } of roleConditionProblems(conditions)) {
        ctx.addIssue({ code: 'custom', path, message });
      }
    })
    .optional(),
});

export const createRoleSchema = z.object({
  name: z
    .string()
    .min(2)
    .max(50)
    .regex(/^[a-zA-Z0-9][a-zA-Z0-9 _-]*$/),
  description: z.string().max(255).optional(),
  permissions: z.array(permissionInputSchema).default([]),
});

export const updateRoleSchema = z.object({
  description: z.string().max(255).optional(),
  permissions: z.array(permissionInputSchema).optional(),
});

/** Replace the full permission set of a role (granular permission editing). */
export const updateRolePermissionsSchema = z.object({
  permissions: z.array(permissionInputSchema),
});

/** Replace the set of roles assigned to a user. */
export const assignUserRolesSchema = z.object({
  roleIds: z.array(uuidSchema),
});

export const memberRoleFormSchema = z.object({
  roleId: uuidSchema.nullable(),
});

export const roleEditorSchema = z.object({
  name: createRoleSchema.shape.name,
  description: createRoleSchema.shape.description,
  permissions: z.array(permissionInputSchema),
});

export const roleResponseSchema = z.object({
  id: uuidSchema,
  name: z.string(),
  description: z.string().nullable(),
  isSystem: z.boolean(),
  organizationId: uuidSchema.nullable(),
  permissions: z.array(permissionSchema),
  createdAt: instantSchema,
  updatedAt: instantSchema,
});

export type PermissionDto = z.infer<typeof permissionSchema>;
export type CreateRoleDto = z.infer<typeof createRoleSchema>;
export type UpdateRoleDto = z.infer<typeof updateRoleSchema>;
export type UpdateRolePermissionsDto = z.infer<typeof updateRolePermissionsSchema>;
export type AssignUserRolesDto = z.infer<typeof assignUserRolesSchema>;
export type MemberRoleFormDto = z.infer<typeof memberRoleFormSchema>;
export type RoleEditorDto = z.infer<typeof roleEditorSchema>;
export type RoleResponse = z.infer<typeof roleResponseSchema>;
