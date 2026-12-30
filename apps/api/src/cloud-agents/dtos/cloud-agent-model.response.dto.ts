import {
  cloudAgentModelResponseSchema,
  cloudAgentRepositoryPageMetaSchema,
  cloudAgentRepositoryPageResponseSchema,
  cloudAgentRepositoryResponseSchema,
} from '@oppenheimer/api-contracts/cloud-agents';
import { createZodDto } from 'nestjs-zod';

/** A model a vendor offers the caller's cloud agents, besides its own default. */
export class CloudAgentModelResponseDto extends createZodDto(cloudAgentModelResponseSchema) {}

/** A repository the vendor can reach for the caller. */
export class CloudAgentRepositoryResponseDto extends createZodDto(
  cloudAgentRepositoryResponseSchema,
) {}

/** Where a page stands in the vendor's whole answer. */
export class CloudAgentRepositoryPageMetaDto extends createZodDto(
  cloudAgentRepositoryPageMetaSchema,
) {}

/** One page of the repositories a vendor can reach for the caller, by URL. */
export class CloudAgentRepositoryPageResponseDto extends createZodDto(
  cloudAgentRepositoryPageResponseSchema,
) {}
