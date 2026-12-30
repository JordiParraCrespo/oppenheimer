import { SESSION_HOST_READ_STATES } from '@oppenheimer/shared';
import { instantSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';

export const sessionPreviewResponseSchema = z
  .object({
    url: z.string().meta({
      description:
        "Where the preview opens: the port's own origin under the deployment's preview domain, carrying a single-use ticket that lives 60 seconds. Open it in the Browser tab's frame or a tab of its own; the origin keeps the reader in a cookie of its own from there.",
      example:
        'http://p5173-3f0d9e2c6a4b4e9a9c3d7b1e5a2f8c40.preview.localhost:3011/__oppenheimer/enter?ticket=…&path=%2F&embed=1',
    }),
    expiresAt: instantSchema.meta({ description: 'The ticket in `url` is refused after this.' }),
  })
  .meta({ id: 'SessionPreviewResponseDto' });

export const sessionPortSchema = z
  .object({
    port: z.number().meta({ example: 5173 }),
    process: z
      .string()
      .optional()
      .meta({ description: 'The command listening on it.', example: 'node' }),
  })
  .meta({ id: 'SessionPortDto' });

export const sessionPortsResponseSchema = z
  .object({
    state: z.enum(SESSION_HOST_READ_STATES).meta({
      description:
        '`listed`: `ports` is what the session listens on now. `host_offline`: the host has no link. `not_supported`: its runner cannot list ports.',
    }),
    ports: z.array(sessionPortSchema).meta({
      description: 'The TCP ports the session’s own processes listen on, from 1024 up, in order.',
    }),
  })
  .meta({ id: 'SessionPortsResponseDto' });
