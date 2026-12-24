import {
  Button,
  Skeleton,
  StepHeader,
  SuccessMark,
  SummaryCard,
  SummaryRow,
} from '@oppenheimer/design-system-web';
import {
  useHosts,
  useInstallationRepositories,
  useInstallations,
  useOrganizations,
} from '@oppenheimer/frontend-consumer/react';
import { LoadingStatus } from '@oppenheimer/frontend-web';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { codeValue, hostValue, workspaceValue } from './lib/ready-values';
import { ValueSkeleton } from './value-skeleton';

/** Where the workspace's name goes in the lead while it loads. */
const NAME_SLOT = '\u0000';

/**
 * The landing after onboarding. Each row finds what its step produced by the
 * id that step carried here, not the head of a list, or an account with an
 * older machine or a second GitHub account would be shown the wrong row. A
 * skipped step (GitHub and host both can be) has nothing to show, and its row
 * says so rather than printing a zero.
 */
export function OnboardingReadyScreen({
  installationId,
  hostId,
}: {
  /** The installation Connect GitHub wrote, when it ran. */
  installationId?: string;
  /** The host Add host paired, when it ran. */
  hostId?: string;
}) {
  const { t } = useTranslation();

  const organizations = useOrganizations();
  const installations = useInstallations();
  const hosts = useHosts();
  const connected = Boolean(installationId);
  const paired = Boolean(hostId);

  // The workspace is genuinely the caller's only one — it is personal, and the
  // claim step wrote to that row.
  const workspace = organizations.data?.[0];
  const installation = connected
    ? installations.data?.find((row) => row.id === installationId)
    : undefined;
  const host = paired ? hosts.data?.find((row) => row.id === hostId) : undefined;
  const repositories = useInstallationRepositories(
    installation && !installation.coversEveryRepository ? installation.id : undefined,
  );

  const loading =
    organizations.isPending ||
    (installationId !== undefined && installations.isPending) ||
    (hostId !== undefined && hosts.isPending);
  const [beforeName, afterName] = t('onboarding.flow.ready.description', {
    workspace: NAME_SLOT,
  }).split(NAME_SLOT);

  return (
    <div aria-busy={loading || undefined} className="flex flex-col gap-6">
      {loading && <LoadingStatus />}
      <div className="flex flex-col gap-3.5">
        <SuccessMark label={t('onboarding.flow.ready.doneLabel')} />
        {/* The lead names the workspace, so it waits for it: a bar in the
            name's place while it loads, and no lead when there is none to
            name (the Workspace row says why). */}
        {workspace ? (
          <StepHeader title={t('onboarding.flow.ready.title')}>
            {t('onboarding.flow.ready.description', { workspace: workspace.name })}
          </StepHeader>
        ) : (
          <div>
            <StepHeader title={t('onboarding.flow.ready.title')} />
            {organizations.isPending && (
              <div className="mt-2.5 text-body leading-normal text-pretty text-fg-muted">
                {beforeName}
                <span className="inline-flex h-5.5 items-center align-bottom">
                  <Skeleton shape="sm" className="h-3.5 w-28" />
                </span>
                {afterName}
              </div>
            )}
          </div>
        )}
      </div>

      <SummaryCard>
        <SummaryRow label={t('onboarding.flow.ready.workspace')}>
          {workspaceValue(
            {
              value: workspace,
              isPending: organizations.isPending,
              isError: organizations.isError,
            },
            t,
          ) ?? <ValueSkeleton className="h-3 w-40" />}
        </SummaryRow>
        <SummaryRow label={t('onboarding.flow.ready.code')}>
          {codeValue(
            connected,
            {
              value: installation,
              isPending: installations.isPending,
              isError: installations.isError,
            },
            {
              value: repositories.data,
              isPending: repositories.isPending,
              isError: repositories.isError,
            },
            t,
          ) ?? <ValueSkeleton className="h-3 w-32" />}
        </SummaryRow>
        <SummaryRow label={t('onboarding.flow.ready.host')}>
          {hostValue(
            paired,
            { value: host, isPending: hosts.isPending, isError: hosts.isError },
            t,
          ) ?? <ValueSkeleton className="h-3 w-36" />}
        </SummaryRow>
      </SummaryCard>

      {/* `replace`: the walk ends here, so the landing should not be the entry
          Back returns to. The route's own guard is what makes that a rule
          rather than a habit — a typed or bookmarked `/onboarding/ready`
          without the walk never mounts this page at all. */}
      <Button size="lg" block render={<Link to="/" replace />}>
        {t('onboarding.flow.ready.go')}
      </Button>
    </div>
  );
}
