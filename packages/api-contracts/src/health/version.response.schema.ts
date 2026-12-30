import { z } from 'zod';

export const versionResponseSchema = z
  .object({
    version: z.string().meta({
      description: 'The release this API runs, as in its package.json.',
      example: '0.3.0',
    }),
  })
  .meta({ id: 'VersionResponseDto' });
