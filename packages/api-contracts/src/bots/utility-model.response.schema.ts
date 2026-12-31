import { BOT_PROVIDERS, UTILITY_MODEL_CHOICES } from '@oppenheimer/shared';
import { z } from 'zod';

/** What a workspace's session titles run on: null is automatic, or the provider's default model. */
export const utilityModelResponseSchema = z
  .object({
    provider: z.enum(UTILITY_MODEL_CHOICES).nullable().meta({
      description:
        'The provider the short calls use, or `off` for none; null for automatic: the server’s own model, when it has one.',
    }),
    model: z.string().nullable().meta({
      description:
        'The chosen provider’s model; null for that provider’s default, and when no provider is chosen.',
    }),
    available: z
      .array(z.enum(BOT_PROVIDERS))
      .meta({ description: 'The bot providers the workspace holds a credential for.' }),
    server: z
      .boolean()
      .meta({ description: 'Whether the server has a model of its own: what automatic runs on.' }),
  })
  .meta({ id: 'UtilityModelResponseDto' });
