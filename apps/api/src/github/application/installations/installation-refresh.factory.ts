import type { UserId } from '@oppenheimer/shared';
import type { RefreshInstallationProps } from '../../domain/github-installation.entity';
import type { GithubInstallationClaim } from '../../infrastructure/github-app.port';

/** What an installation is refreshed with, from the claim GitHub answered for the person who made it. */
export function refreshPropsOf(
  claim: GithubInstallationClaim,
  installedByUserId: UserId,
): RefreshInstallationProps {
  return {
    accountLogin: claim.accountLogin,
    accountType: claim.accountType,
    repositorySelection: claim.repositorySelection,
    installedByUserId,
    suspendedAt: claim.suspendedAt,
  };
}
