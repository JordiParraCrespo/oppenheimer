import { z } from 'zod';

export const resourceActionSchema = z
  .object({
    name: z.string().meta({ example: 'read' }),
    label: z.string().optional().meta({ example: 'View projects' }),
    sensitive: z.boolean().optional().meta({
      description: 'Flagged in the role builder. Not treated differently at request time.',
      example: false,
    }),
  })
  .meta({ id: 'ResourceActionDto' });

export const authzResourceSchema = z
  .object({
    subject: z.string().meta({ example: 'Project' }),
    label: z.string().meta({ example: 'Projects' }),
    group: z.string().meta({ example: 'control-plane' }),
    actions: z.array(resourceActionSchema),
    fields: z
      .array(z.string())
      .optional()
      .meta({
        description: 'Attributes that may be granted or denied individually.',
        example: ['name'],
      }),
    scopes: z.array(z.string()).meta({
      description: 'Scope dimensions this resource can be narrowed by.',
      example: ['organization'],
    }),
    credentialScope: z.string().optional().meta({
      description: 'Credential-scope group, when the resource is reachable by API tokens.',
      example: 'projects',
    }),
  })
  .meta({ id: 'AuthzResourceDto' });

export const authzResourceGroupSchema = z
  .object({
    group: z.string().meta({ example: 'control-plane' }),
    resources: z.array(authzResourceSchema),
  })
  .meta({ id: 'AuthzResourceGroupDto' });

export const authzRuleSchema = z
  .object({
    action: z.string().meta({ example: 'read' }),
    subject: z.string().meta({ example: 'Project' }),
  })
  .meta({ id: 'AuthzRuleDto' });

export const authzCatalogResponseSchema = z
  .object({
    groups: z.array(authzResourceGroupSchema),
    grantable: z.array(authzRuleSchema).meta({
      description:
        'Rules the caller may put on a role. Anything outside this list is rejected, so the role builder can disable it up front.',
    }),
  })
  .meta({ id: 'AuthzCatalogResponseDto' });
