import { LOCALES, TABLE_DENSITIES, THEMES } from '@oppenheimer/shared';
import { instantSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';

/**
 * Returned with the defaults filled in when the user has never saved any, so a
 * client never has to decide what "unset" means.
 */
export const userSettingsResponseSchema = z
  .object({
    userId: z.string(),
    theme: z.enum(THEMES),
    locale: z.enum(LOCALES),
    density: z.enum(TABLE_DENSITIES),
    weeklyDigest: z.boolean(),
    productUpdates: z.boolean(),
    claudeRemoteControl: z.boolean().meta({
      description:
        "Show sessions in the Claude app: the account's hosts start Claude Code with Remote Control",
    }),
    attentionIdleSeconds: z.number().meta({
      description:
        'Seconds without input after which the console stops counting time on a session as attended (15 to 600)',
    }),
    createdAt: instantSchema,
    updatedAt: instantSchema,
  })
  .meta({ id: 'UserSettingsResponseDto' });
