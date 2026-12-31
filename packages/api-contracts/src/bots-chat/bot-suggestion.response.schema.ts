import { z } from 'zod';

/** `GET /bots/:id/suggestion`. */
export const botSuggestionResponseSchema = z
  .object({
    suggestion: z.string().nullable().meta({
      description:
        "The person's likely next message, offered in the composer; null when there is none to offer.",
    }),
  })
  .meta({ id: 'BotSuggestionResponseDto' });
