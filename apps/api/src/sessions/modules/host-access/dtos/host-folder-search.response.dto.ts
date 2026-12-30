import {
  hostFolderSearchResponseSchema,
  hostFoundFolderResponseSchema,
} from '@oppenheimer/api-contracts/sessions';
import { createZodDto } from 'nestjs-zod';

/** One folder the search found. */
export class HostFoundFolderResponseDto extends createZodDto(hostFoundFolderResponseSchema) {}

/**
 * The folder picker's search:
 * the folders under the host's home whose name holds what was typed, as its
 * runner found them just now, best match first.
 */
export class HostFolderSearchResponseDto extends createZodDto(hostFolderSearchResponseSchema) {}
