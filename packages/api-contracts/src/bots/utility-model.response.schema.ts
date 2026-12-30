import { BOT_PROVIDERS, UTILITY_MODEL_CHOICES } from '@oppenheimer/shared';
import { z } from 'zod';

/** What a workspace's session titles run on: null is automatic, or the provider's default model. */
export const utilityModelResponseSchema = z
  .object({
    provider: z.enum(UTILITY_MODEL_CHOICES).nullable(),
    model: z.string().nullable(),
    available: z
      .array(z.enum(BOT_PROVIDERS))
      .meta({ description: 'The bot providers the workspace holds a credential for.' }),
    server: z
      .boolean()
      .meta({ description: 'Whether the server has a model of its own: what automatic runs on.' }),
  })
  .meta({ id: 'UtilityModelResponseDto' });
