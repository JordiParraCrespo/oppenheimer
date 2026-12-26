import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { CloudAgentResolver } from '../../application/cloud-agent.resolver';
import type { CloudAgentRepositoryListing } from '../../application/cloud-agent-provider.port';
import { FindCloudAgentRepositoriesPageQuery } from './find-cloud-agent-repositories-page.query';

/** The repositories a vendor can reach for the caller, as URLs: the vendor’s whole, cached answer. */
@QueryHandler(FindCloudAgentRepositoriesPageQuery)
export class FindCloudAgentRepositoriesPageQueryHandler
  implements IQueryHandler<FindCloudAgentRepositoriesPageQuery, CloudAgentRepositoryListing>
{
  constructor(private readonly resolver: CloudAgentResolver) {}

  async execute({
    scope,
    provider,
  }: FindCloudAgentRepositoriesPageQuery): Promise<CloudAgentRepositoryListing> {
    const call = await this.resolver.callForNamed(scope, provider);
    return call.provider.repositories(call.grant);
  }
}
