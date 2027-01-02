import type { GithubRepository } from './github-app.port';

export interface RawRepository {
  id: number;
  name: string;
  full_name: string;
  default_branch: string;
  private: boolean;
  archived: boolean;
  pushed_at: string | null;
}

export function toRepository(repository: RawRepository): GithubRepository {
  return {
    githubRepoId: repository.id,
    name: repository.name,
    fullName: repository.full_name,
    defaultBranch: repository.default_branch,
    private: repository.private,
    archived: repository.archived,
    pushedAt: repository.pushed_at ?? null,
  };
}
