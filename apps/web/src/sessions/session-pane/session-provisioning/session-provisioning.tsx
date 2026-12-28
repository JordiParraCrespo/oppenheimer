import { Callout, Stepper } from '@oppenheimer/design-system-web';
import { type SessionEntity, sessionAgentLabel } from '@oppenheimer/frontend-consumer';
import { useHosts, useSessionStartProgress } from '@oppenheimer/frontend-consumer/react';
import {
  ErrorAlert,
  PageFrame,
  StartFailureDetail,
  StartFailureHelp,
  useStartFailure,
} from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { ElapsedClock } from '../../components/elapsed-clock';
import { SessionStatusHead } from '../../components/session-status-head';
import { useStartLogStalled } from './hooks/use-start-log-stalled';
import { PENDING_START, provisioningSteps } from './lib/provisioning-steps';
import { SessionRetryStart } from './session-retry-start';

/**
 * A session that is not a terminal yet.
 *
 * The provisioning pane: the host as the eyebrow, "Starting your session",
 * the scope line, and named steps with a ring, a check and a mono meta line,
 * so a slow step is diagnosable instead of just slow. The steps are the
 * host's own account of the start, read off the session's log; a step the
 * host has not reported is pending, so nothing on this pane advances on its
 * own.
 */
export function SessionProvisioning({ session }: { session: SessionEntity }) {
  const { t } = useTranslation();
  const failed = session.lifecycle === 'failed';
  // Mounted while the start is in hand, which outlasts the row's `starting`:
  // the row opens with the pane, and this pane stays until the agent runs.
  const progress = useSessionStartProgress(session.id, { starting: !failed, failed });
  // A read that fails once is a blip the next poll clears; only reads that
  // keep failing are worth an alert over steps that may still be advancing.
  const stalled = useStartLogStalled(progress);
  // The list is the one place a host's name and presence live. Only this
  // host's two are subscribed to, so a refetch of the host list re-renders
  // this pane when one of them changes and not otherwise.
  const { data: hostRow } = useHosts({
    select: (hosts) => {
      const row = hosts.find((candidate) => candidate.id === session.hostId);
      return row ? { id: row.id, name: row.name, online: row.online } : undefined;
    },
  });
  const host = hostRow?.name ?? t('sessions.provisioning.steps.host.fallback');
  const checkout = session.cwdCheckout;

  const failure = useStartFailure(progress.data?.failure, t('sessions.provisioning.failed'));
  const steps = provisioningSteps(
    progress.data?.steps ?? PENDING_START,
    {
      host,
      hostOffline: session.isHostOffline,
      repo: checkout?.repositoryName ?? session.slug,
      branch: checkout?.branch ?? session.slug,
      agent: sessionAgentLabel(session.agent),
      failure: failure?.reason ?? null,
      folder: session.isFolder ? session.folderPath : null,
      shell: session.agent === 'shell',
      cloud: session.isCloud,
      skipsCheckout: session.isCloud && session.agent !== 'claude-code',
    },
    t,
  );

  return (
    // The session's route is `full`, for the terminal it becomes; while it is
    // being prepared it is a page, the shell's frame at the `status` measure
    // (`.op-provision__inner`, centred in the pane).
    <PageFrame size="status">
      <div>
        <SessionStatusHead
          eyebrow={host}
          title={t(failed ? 'sessions.provisioning.failedTitle' : 'sessions.provisioning.title')}
          lead={failed ? t('sessions.provisioning.failedLead') : session.scopeLabel}
        />

        {/* The one start that is slow on purpose: said up front, so the wait
            reads as a first time rather than as something stuck. */}
        {progress.data?.downloading ? (
          <Callout className="mt-6.5">{t('sessions.provisioning.downloading')}</Callout>
        ) : null}

        <ErrorAlert
          error={stalled ? progress.error : null}
          fallback={t('sessions.provisioning.progressFailed')}
          className="mt-6.5"
        />

        <Stepper
          className="mt-6.5"
          steps={steps}
          // An element, not a string: the one-second tick re-renders the clock,
          // not this pane.
          elapsed={<ElapsedClock since={session.createdAt} ticking={!failed} />}
          status={t(failed ? 'sessions.provisioning.failed' : 'sessions.provisioning.working')}
        />

        {/* What the reason cannot say in a line, for the codes that need it. */}
        {failed && failure?.help ? (
          <StartFailureHelp help={failure.help} className="mt-6.5" />
        ) : null}
        {/* The host's own words, English and for whoever reads its logs: a
            secondary line under the translated reason, never the reason. */}
        {failed && failure?.detail ? (
          <StartFailureDetail detail={failure.detail} className="mt-4" />
        ) : null}
        {/* A start on a host can be sent again: not one at a vendor, which has no
            host, nor a cloud task its vendor took and later failed. */}
        {failed && session.hostId && !session.cloudSessionId ? (
          <SessionRetryStart
            sessionId={session.id}
            // A terminal on the host to fix the start in, while it can open one.
            host={hostRow?.online ? hostRow : null}
          />
        ) : null}
      </div>
    </PageFrame>
  );
}
