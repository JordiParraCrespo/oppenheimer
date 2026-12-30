import { SCOPE_RESOURCES, SCOPES } from '@oppenheimer/shared';
import { z } from 'zod';

/**
 * A CASL rule backing a permission level. A user may only grant the level if
 * their own ability satisfies at least one of these.
 */
export const scopePolicySchema = z
  .object({
    action: z.string().meta({ example: 'read' }),
    subject: z.string().meta({ example: 'User' }),
  })
  .meta({ id: 'ScopePolicyDto' });

/** One access level (Read or Edit) of a permission group. */
export const scopeLevelSchema = z
  .object({
    scope: z.enum(SCOPES).meta({ example: 'users:read' }),
    label: z.string().meta({ example: 'Read' }),
    description: z.string().meta({ example: 'Browse the user directory.' }),
    policies: z
      .array(scopePolicySchema)
      .meta({ description: 'Empty when the level governs the caller’s own account only.' }),
  })
  .meta({ id: 'ScopeLevelDto' });

/** The two levels every permission group offers. Edit implies Read. */
export const scopeLevelsSchema = z
  .object({
    read: scopeLevelSchema,
    write: scopeLevelSchema,
  })
  .meta({ id: 'ScopeLevelsDto' });

/** A resource a credential can be scoped to, with its Read and Edit levels. */
export const permissionGroupSchema = z
  .object({
    resource: z.enum(SCOPE_RESOURCES).meta({ example: 'users' }),
    label: z.string().meta({ example: 'Users' }),
    description: z.string().meta({ example: 'The user directory.' }),
    sensitive: z.boolean().optional().meta({
      description:
        'Grants account-takeover-adjacent powers. Consent and token screens call these out; enforcement treats them like any other group.',
    }),
    levels: scopeLevelsSchema,
  })
  .meta({ id: 'PermissionGroupDto' });

/**
 * The permission catalog plus the subset the caller may actually grant. The
 * catalog itself is static and also available from `@oppenheimer/shared`; what only
 * the server can answer is `grantable`, which depends on the caller's roles.
 */
export const permissionCatalogResponseSchema = z
  .object({
    groups: z.array(permissionGroupSchema).meta({
      description:
        'Every permission group, each with a Read and an Edit level. Render these as the permission picker.',
    }),
    grantable: z.array(z.enum(SCOPES)).meta({
      description:
        'Scopes the caller may put on a token. Anything outside this list is refused at creation.',
      example: ['profile:read', 'users:read'],
    }),
  })
  .meta({ id: 'PermissionCatalogResponseDto' });
