import { hostCloudHost } from '@oppenheimer/frontend-consumer';
import { useCloudAgentStatus, useHosts } from '@oppenheimer/frontend-consumer/react';
import { useErrorMessage } from '@oppenheimer/frontend-core/react';
import { HOST_CLOUD_AGENT_IDS } from '@oppenheimer/shared/agents';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { useConsoleDialog } from '@/lib/console';
import {
  hostCloudCopy,
  toCloudOptions,
  toHostOptions,
  toStartFromOptions,
} from '../../../../lib/session-options';
import { useSearchPick } from '../hooks/use-search-pick';
import { usePlacePick } from './hooks/use-place-pick';
import { NewSessionCodexEnvironments } from './new-session-codex-environments';
import { PlaceSelect } from './place-select';

/**
 * The place chip, bound to the draft: a host and where on it — a new
 * worktree, a folder already there, or Claude Code's or Codex's cloud started
 * from it — or a vendor's cloud the console launches the session at
 * (`cloudProvider`). Each host-cloud row under Cloud picks a host that can
 * start its agent's cloud (`hostCloudHost`). It reads the hosts and
 * whether the reader can run in the cloud, because it draws both. Add host…
 * asks the console for its Add a host dialog; the machine it pairs is picked
 * here the moment Use this host is pressed. A vendor with no key yet goes to
 * Settings → Cloud agents. `?host=` still names one in the address, for a
 * link that arrives with a machine.
 *
 * What a pick writes to the draft is `usePlacePick`'s. The Start from panes'
 * rows are judged here from the hosts (`toStartFromOptions`).
 */
export function NewSessionPlace() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const search = useSearch({ from: '/_authenticated/sessions/new' });
  const dialogs = useConsoleDialog();
  const draft = usePlacePick();

  const resolveError = useErrorMessage();
  const hosts = useHosts();
  const status = useCloudAgentStatus();
  useSearchPick(search.host, hosts.data, true, (picked) => draft.pickHost(picked.id));
  const hostOptions = toHostOptions(hosts.data ?? [], { offline: t('sessions.new.host.offline') });
  const hostClouds = HOST_CLOUD_AGENT_IDS.map((rowAgent) => {
    const from = hostCloudHost(hosts.data ?? [], draft.hostId, rowAgent);
    return {
      agent: rowAgent,
      host: hostOptions.find((option) => option.value === from?.id) ?? null,
      startFrom: toStartFromOptions(hosts.data ?? [], rowAgent, {
        offline: t('sessions.new.host.offline'),
        cannot: t(hostCloudCopy(rowAgent).where.cannot),
      }),
    };
  });

  return (
    <PlaceSelect
      hosts={hostOptions}
      // A remembered host the workspace no longer has is shown as none once
      // the list answers, the way the project chip treats a project.
      hostId={hosts.data?.some((candidate) => candidate.id === draft.hostId) ? draft.hostId : null}
      place={draft.place}
      cloudAgent={draft.cloudAgent}
      hostClouds={hostClouds}
      clouds={toCloudOptions(status.data, { connect: t('sessions.new.where.connect') })}
      cloud={draft.cloudProvider}
      onHostChange={draft.pickHost}
      onPlaceChange={draft.pickPlace}
      onHostCloudChange={draft.pickHostCloud}
      onCloudChange={draft.pickVendor}
      onConnectCloud={() => navigate({ to: '/settings/cloud-agents' })}
      onAddHost={() => dialogs.open({ kind: 'add-host', onUseHost: draft.pickHost })}
      environments={({ hostId, query, close }) => (
        <NewSessionCodexEnvironments hostId={hostId} query={query} onDone={close} />
      )}
      environment={draft.environment}
      loading={hosts.isPending}
      failure={
        hosts.isError ? resolveError(hosts.error, t('sessions.new.host.failed')).message : undefined
      }
    />
  );
}
