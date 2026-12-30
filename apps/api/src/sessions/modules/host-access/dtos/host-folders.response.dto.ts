import {
  hostFolderEntryResponseSchema,
  hostFoldersResponseSchema,
  hostRecentFolderResponseSchema,
} from '@oppenheimer/api-contracts/sessions';
import { createZodDto } from 'nestjs-zod';

/** One sub-directory of the listed folder. */
export class HostFolderEntryResponseDto extends createZodDto(hostFolderEntryResponseSchema) {}

/** A folder the caller started sessions in on this host before. */
export class HostRecentFolderResponseDto extends createZodDto(hostRecentFolderResponseSchema) {}

/**
 * One directory on a host for the folder picker: its sub-directories as the
 * runner listed them just now — names only, never files, hidden ones left out —
 * and the caller's recent folders on the host, from the API's own rows.
 */
export class HostFoldersResponseDto extends createZodDto(hostFoldersResponseSchema) {}
