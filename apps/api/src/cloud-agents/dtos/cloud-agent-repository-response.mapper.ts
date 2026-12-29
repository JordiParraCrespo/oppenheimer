import { Injectable } from '@nestjs/common';
import { toPageMeta } from '@oppenheimer/backend-core';
import type { CloudAgentRepositoryListing } from '../application/cloud-agent-provider.port';
import type { CloudAgentRepositoryPageResponseDto } from './cloud-agent-model.response.dto';

@Injectable()
export class CloudAgentRepositoryResponseMapper {
  /**
   * The page `query` asks for of a vendor's whole answer, by URL and each URL
   * once: the vendor promises no order, and an answer asked again between two
   * pages must not move the rows under the reader.
   */
  toPageResponse(
    { urls, stoppedShort }: CloudAgentRepositoryListing,
    { page, limit }: { page: number; limit: number },
  ): CloudAgentRepositoryPageResponseDto {
    const ordered = [...new Set(urls)].sort();
    const start = (page - 1) * limit;
    return {
      data: ordered.slice(start, start + limit).map((url) => ({ url })),
      meta: { ...toPageMeta({ count: ordered.length, page, limit }), stoppedShort },
    };
  }
}
