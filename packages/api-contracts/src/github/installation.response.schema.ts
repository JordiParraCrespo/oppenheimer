import { instantSchema, uuidSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';
import { listPageMetaSchema, pageSchema } from '../common/index.js';

export const installationResponseSchema = z
  .object({
    id: uuidSchema.meta({
      description: 'The control-plane id. Everything but the connect body uses this.',
    }),
    organizationId: uuidSchema,
    githubInstallationId: z
      .number()
      .meta({ description: 'GitHub’s own installation id.', example: 45678901 }),
    accountLogin: z
      .string()
      .meta({ description: 'The account the App is installed on.', example: 'acme-labs' }),
    accountType: z.enum(['User', 'Organization']).meta({ example: 'Organization' }),
    repositorySelection: z
      .enum(['all', 'selected'])
      .meta({ description: 'What the installation dialog granted. GitHub enforces it, not us.' }),
    installedByUserId: uuidSchema.meta({ description: 'The account that connected it.' }),
    suspendedAt: instantSchema.nullable().optional().meta({
      description:
        'Set while GitHub reports the installation suspended; nothing resolves until it clears.',
    }),
    createdAt: instantSchema,
    updatedAt: instantSchema,
  })
  .meta({ id: 'InstallationResponseDto' });

/** One page of a workspace’s GitHub installations, newest first. */
export const installationPageResponseSchema = pageSchema(
  installationResponseSchema,
  listPageMetaSchema,
).meta({ id: 'InstallationPageResponseDto' });
