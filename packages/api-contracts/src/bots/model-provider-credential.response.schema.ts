import { MODEL_PROVIDERS } from '@oppenheimer/shared';
import { instantSchema, uuidSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';

/** One of a provider's keys as the console sees it: its last characters, never the key. */
export const modelProviderKeyResponseSchema = z
  .object({
    id: uuidSchema,
    keyHint: z.string().meta({
      description: "The key's last four characters, so a person can tell which one it is.",
    }),
    spentAt: instantSchema.nullable().meta({
      description:
        'When a call on it was refused because the account behind it is out of credit or quota; null while it is not known to be spent. Calls move on to the next key, and come back to a spent one only once every key is spent.',
    }),
    updatedAt: instantSchema,
  })
  .meta({ id: 'ModelProviderKeyResponseDto' });

/** One provider's keys as the console sees them: whether there are any, never what they are. */
export const modelProviderCredentialResponseSchema = z
  .object({
    provider: z.enum(MODEL_PROVIDERS),
    configured: z
      .boolean()
      .meta({ description: 'Whether the workspace has a key for this provider.' }),
    keyHint: z.string().nullable().meta({
      description:
        "The first key's last four characters, so a person can tell which one is stored. Null when no key is stored.",
    }),
    keys: z.array(modelProviderKeyResponseSchema).meta({
      description:
        'Every key stored for the provider, in the order a call tries them while none is spent. A sign-in is one.',
    }),
    updatedAt: instantSchema
      .nullable()
      .meta({ description: 'When the credential last changed; null when none is stored.' }),
    isDefault: z.boolean().meta({
      description:
        'Whether a new bot starts on this provider: the one the workspace marked, else the key it stored first, else Anthropic. Exactly one row is.',
    }),
  })
  .meta({ id: 'ModelProviderCredentialResponseDto' });
