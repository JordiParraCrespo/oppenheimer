import { instantSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';

export const desktopTicketResponseSchema = z
  .object({
    ticket: z.string().meta({
      description:
        'Single-use, 60 seconds. Present it in `Sec-WebSocket-Protocol` when opening the desktop socket — never in the URL.',
    }),
    url: z.string().meta({
      description: 'The path to open the WebSocket on, on this API’s own origin.',
      example: '/api/v1/relay/desktop',
    }),
    expiresAt: instantSchema,
  })
  .meta({ id: 'DesktopTicketResponseDto' });
