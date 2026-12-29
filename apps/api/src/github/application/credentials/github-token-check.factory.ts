import type { GithubTokenCheck } from '../../database/github-token.repository.port';
import type { GithubTokenInspection } from '../../infrastructure/github-tokens.port';

/** What a check of the token found, in the shape it is kept in. */
export function tokenCheckOf(inspection: GithubTokenInspection, now: Date): GithubTokenCheck {
  return {
    kind: inspection.kind,
    githubUserId: inspection.githubUserId,
    login: inspection.login,
    scopes: inspection.scopes,
    expiresAt: inspection.expiresAt,
    repositories: inspection.repositories.map((repository) => ({
      githubRepoId: repository.githubRepoId,
      name: repository.name,
      fullName: repository.fullName,
      defaultBranch: repository.defaultBranch,
      private: repository.private,
      archived: repository.archived,
    })),
    stoppedShort: inspection.stoppedShort,
    checkedAt: now,
  };
}
