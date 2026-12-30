import {
  artifactResponseSchema,
  artifactSummaryResponseSchema,
  sharedArtifactResponseSchema,
} from '@oppenheimer/api-contracts/artifacts';
import { createZodDto } from 'nestjs-zod';

/** An artifact as the list shows it: everything but its page. */
export class ArtifactSummaryResponseDto extends createZodDto(artifactSummaryResponseSchema) {}

/** What a public link opens: the page and its title, nothing about its workspace or bot. */
export class SharedArtifactResponseDto extends createZodDto(sharedArtifactResponseSchema) {}

/** One artifact with its page. */
export class ArtifactResponseDto extends createZodDto(artifactResponseSchema) {}
