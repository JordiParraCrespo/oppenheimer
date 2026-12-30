import { instantSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';

export const installStartResponseSchema = z
  .object({
    url: z.string().meta({
      description:
        'The GitHub App’s installation page, with `state` already on it. Send the browser here.',
      example:
        'https://github.com/apps/oppenheimer/installations/new?state=kX9_mZq-4vR2tY7wB1nC3dE5fG8hJ0kLpQ6sU2xV4yA',
    }),
    state: z.string().meta({
      description:
        'Single use, 15 minutes, bound to the caller and the workspace. GitHub echoes it on the install redirect; post it back as `state` on `POST /installations`.',
    }),
    expiresAt: instantSchema,
  })
  .meta({ id: 'InstallStartResponseDto' });
