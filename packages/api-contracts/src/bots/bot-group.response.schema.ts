import { instantSchema, uuidSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';

export const botGroupResponseSchema = z
  .object({
    id: uuidSchema,
    name: z.string().meta({ example: 'Engineering' }),
    position: z.number().meta({ description: 'Its order in the sidebar, from 0.' }),
    createdAt: instantSchema,
    updatedAt: instantSchema,
  })
  .meta({ id: 'BotGroupResponseDto' });
