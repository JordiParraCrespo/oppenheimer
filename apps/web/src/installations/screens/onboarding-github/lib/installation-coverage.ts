import type { InstallationEntity } from '@oppenheimer/frontend-consumer';
import type { TFunction } from 'i18next';

/** What an installation covers: every repository, or how many; the account alone while the count is in flight. */
export function installationCoverage(
  installation: Pick<InstallationEntity, 'coversEveryRepository'>,
  repositoryCount: number | undefined,
  t: TFunction,
): string {
  if (installation.coversEveryRepository) return t('onboarding.flow.github.connectedAll');
  if (repositoryCount === undefined) return t('onboarding.flow.github.connectedPending');
  return t('onboarding.flow.github.connected', { count: repositoryCount });
}
