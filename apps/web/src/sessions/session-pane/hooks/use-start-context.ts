import { type SessionEntity, sessionAgentLabel } from '@oppenheimer/frontend-consumer';
import { useHosts } from '@oppenheimer/frontend-consumer/react';
import { useTranslation } from 'react-i18next';
import type { ProvisioningContext } from '../lib/provisioning-steps';

/**
 * What the steps of a session's start are named after, with its host off the
 * host list, the one place a host's name and presence live. Only this host's
 * two are subscribed to, so a refetch of the list re-renders the reader when
 * one of them changes and not otherwise.
 */
export function useStartContext(session: SessionEntity) {
  const { t } = useTranslation();
  const { data: host } = useHosts({
    select: (hosts) => {
      const row = hosts.find((candidate) => candidate.id === session.hostId);
      return row ? { id: row.id, name: row.name, online: row.online } : undefined;
    },
  });
  const checkout = session.cwdCheckout;
  const context: ProvisioningContext = {
    host: host?.name ?? t('sessions.provisioning.steps.host.fallback'),
    hostOffline: session.isHostOffline,
    repo: checkout?.repositoryName ?? session.slug,
    branch: checkout?.branch ?? session.slug,
    agent: sessionAgentLabel(session.agent),
    failure: null,
    folder: session.isFolder ? session.folderPath : null,
    shell: session.agent === 'shell',
    cloud: session.isCloud,
    skipsCheckout: session.isCloud && session.agent !== 'claude-code',
  };
  return { host, context };
}
