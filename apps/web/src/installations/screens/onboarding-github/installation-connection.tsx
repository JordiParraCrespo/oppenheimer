import { Button, Callout, Link as TextLink } from '@oppenheimer/design-system-web';
import type { InstallationEntity } from '@oppenheimer/frontend-consumer';
import type { ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { InstallationCard } from './installation-card';
import { InstallationCardSkeleton } from './installation-card-skeleton';

/**
 * The step's body: a placeholder while the installations are read or a
 * callback is exchanged, then the connected account with Continue and the way
 * to change it, else the offer to connect one, with Skip.
 */
export function InstallationConnection({
  loading,
  installation,
  repositoryCount,
  requested,
  canInstall,
  isStarting,
  onStart,
  next,
  skip,
}: {
  loading: boolean;
  installation: InstallationEntity | undefined;
  repositoryCount?: number;
  /** An install an owner has yet to approve: said over the Connect button. */
  requested: boolean;
  canInstall: boolean;
  isStarting: boolean;
  onStart: () => void;
  next: (installationId: string) => ReactElement;
  skip: ReactElement;
}) {
  const { t } = useTranslation();
  if (loading) return <InstallationCardSkeleton />;
  if (installation) {
    return (
      <div className="flex flex-col gap-5">
        <InstallationCard installation={installation} repositoryCount={repositoryCount} />
        <Button size="lg" block render={next(installation.id)}>
          {t('onboarding.flow.continue')}
        </Button>
        {canInstall && (
          <span className="self-start text-sm">
            <TextLink render={<button type="button" onClick={onStart} disabled={isStarting} />}>
              {t('onboarding.flow.github.change')}
            </TextLink>
          </span>
        )}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3.5">
      {requested ? <Callout tone="info">{t('onboarding.flow.github.requested')}</Callout> : null}
      <Button
        size="lg"
        block
        disabled={!canInstall}
        pending={isStarting}
        pendingLabel={t('onboarding.flow.github.starting')}
        onClick={onStart}
      >
        {t('onboarding.flow.github.connect')}
      </Button>
      <div className="flex flex-col items-start gap-1.5">
        <TextLink render={skip}>{t('onboarding.flow.github.skip')}</TextLink>
        <p className="text-xs leading-normal text-fg-subtle">
          {t('onboarding.flow.github.skipNote')}
        </p>
      </div>
    </div>
  );
}
