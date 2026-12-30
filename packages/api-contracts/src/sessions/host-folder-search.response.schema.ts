import { z } from 'zod';

/** One folder the search found. */
export const hostFoundFolderResponseSchema = z
  .object({
    path: z.string().meta({
      description: 'Its absolute path on the host.',
      example: '/home/jordi/code/acme/billing',
    }),
    branch: z.string().nullable().optional().meta({
      description: 'The branch its checkout is on, when it is a git repository.',
      example: 'main',
    }),
  })
  .meta({ id: 'HostFoundFolderResponseDto' });

/**
 * The folder picker's search:
 * the folders under the host's home whose name holds what was typed, as its
 * runner found them just now, best match first.
 */
export const hostFolderSearchResponseSchema = z
  .object({
    path: z.string().meta({ description: 'The directory searched under.', example: '/home/jordi' }),
    home: z.string().meta({
      description: 'The home directory of the user the runner runs as, so a client can show `~`.',
      example: '/home/jordi',
    }),
    entries: z.array(hostFoundFolderResponseSchema),
    truncated: z.boolean().meta({
      description:
        'The search stopped at its bounds or found more than `entries` carries: a longer name narrows it.',
    }),
  })
  .meta({ id: 'HostFolderSearchResponseDto' });
