import { instantSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';

/** One sub-directory of the listed folder. */
export const hostFolderEntryResponseSchema = z
  .object({
    name: z.string().meta({ description: 'The directory’s name.', example: 'xrp-mobile' }),
    path: z.string().meta({
      description: 'Its absolute path on the host: the listed folder joined with the name.',
      example: '/home/jordi/code/xrp-mobile',
    }),
    branch: z.string().nullable().optional().meta({
      description: 'The branch its checkout is on, when it is a git repository.',
      example: 'main',
    }),
  })
  .meta({ id: 'HostFolderEntryResponseDto' });

/** A folder the caller started sessions in on this host before. */
export const hostRecentFolderResponseSchema = z
  .object({
    path: z
      .string()
      .meta({ description: 'Its absolute path on the host.', example: '/home/jordi/notes' }),
    lastUsedAt: instantSchema.meta({
      description: 'When the caller last started a session in it.',
    }),
  })
  .meta({ id: 'HostRecentFolderResponseDto' });

/**
 * One directory on a host for the folder picker: its sub-directories as the
 * runner listed them just now — names only, never files, hidden ones left out —
 * and the caller's recent folders on the host, from the API's own rows.
 */
export const hostFoldersResponseSchema = z
  .object({
    path: z.string().meta({
      description: 'The directory listed, absolute and cleaned.',
      example: '/home/jordi/code',
    }),
    parent: z
      .string()
      .nullable()
      .optional()
      .meta({ description: 'Its parent; null at the root.', example: '/home/jordi' }),
    home: z.string().meta({
      description: 'The home directory of the user the runner runs as, so a client can show `~`.',
      example: '/home/jordi',
    }),
    branch: z
      .string()
      .nullable()
      .optional()
      .meta({ description: 'The listed directory’s own branch, when it is a git repository.' }),
    entries: z.array(hostFolderEntryResponseSchema),
    truncated: z
      .boolean()
      .meta({ description: 'More directories were there than `entries` carries.' }),
    recent: z.array(hostRecentFolderResponseSchema).meta({
      description:
        'The folders of the caller’s own folder sessions on this host, newest first, at most eight.',
    }),
  })
  .meta({ id: 'HostFoldersResponseDto' });
