import { z } from 'zod';

export const prepareSessionResponseSchema = z
  .object({
    hints: z.array(z.string()).meta({
      description:
        'Why the host was not told: `host_offline` (no live link) or `not_supported` (a runner older than the prepare). Empty when it was.',
      example: [],
    }),
  })
  .meta({ id: 'PrepareSessionResponseDto' });
