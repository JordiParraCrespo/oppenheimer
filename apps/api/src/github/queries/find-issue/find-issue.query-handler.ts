import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import type { IssueAccessPort } from '../../application/issues/issue-access.port';
import type { WorkspaceRepository } from '../../application/pull-requests/pull-request-access.port';
import { ISSUE_ACCESS } from '../../github.di-tokens';
import type { GithubIssue } from '../../infrastructure/github-issues.port';
import { FindIssueQuery } from './find-issue.query';

/** One issue, read live; a number that is a pull request is `GITHUB_016`. */
@QueryHandler(FindIssueQuery)
export class FindIssueQueryHandler
  implements IQueryHandler<FindIssueQuery, { repository: WorkspaceRepository; issue: GithubIssue }>
{
  constructor(
    @Inject(ISSUE_ACCESS)
    private readonly access: IssueAccessPort,
  ) {}

  execute({ scope, address }: FindIssueQuery) {
    return this.access.issue(scope, address);
  }
}
