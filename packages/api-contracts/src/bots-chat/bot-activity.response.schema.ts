import { uuidSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';

export const botActivityResponseSchema = z
  .object({
    working: z
      .array(uuidSchema)
      .meta({ description: 'The bots with a turn queued or running, in no order.' }),
    waitingOnYou: z.array(uuidSchema).meta({
      description:
        'The bots waiting on you, in no order: an approval or a card of questions pending, or, while not working, a turn that failed since you last read the chat.',
    }),
  })
  .meta({ id: 'BotActivityResponseDto' });
