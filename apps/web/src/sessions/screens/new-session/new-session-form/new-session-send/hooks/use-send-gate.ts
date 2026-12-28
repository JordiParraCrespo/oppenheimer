import { useCloudAgentStatus, useHosts } from '@oppenheimer/frontend-consumer/react';
import { CODING_AGENTS, isCodingAgentId } from '@oppenheimer/shared/agents';
import { useWatch } from 'react-hook-form';
import { hasPlace } from '../../../../../lib/session-options';
import { useNewSessionDraft } from '../../hooks/use-new-session-form';

/**
 * Whether the draft can be sent, read off the few of its fields that decide
 * it: a host picked and still paired, or a vendor the reader holds a key for,
 * and a place — one repository for a new worktree, a folder for a folder
 * session (05, 24). Each read answers with as little as it can, so a pick that
 * changes none of them never re-renders the composer.
 */
export function useSendGate() {
  const { control } = useNewSessionDraft();
  const hostId = useWatch({ control, name: 'hostId' });
  // A vendor picked: the session is launched there, with no host.
  const cloudProvider = useWatch({ control, name: 'cloudProvider' });
  const atVendor = cloudProvider !== null;
  // Whether the reader holds a key for the vendor picked: without one, send
  // stays off, and the place chip's Cloud row says to connect it.
  const { data: cloudConnected } = useCloudAgentStatus();
  const vendor = cloudConnected?.providers.find((provider) => provider.id === cloudProvider);
  const connected = vendor?.connected ?? false;
  // What the start posts, not what the picker holds, so the gate and the body agree.
  const placed = useWatch({
    control,
    name: ['where', 'scope', 'folder'],
    compute: ([where, scope, folder]) => hasPlace({ where, scope, folder }),
  });
  // An agent that takes no task on its command line (the blank terminal,
  // ZCode) starts on nothing, and the person types the first one there; a
  // vendor's cloud agent always takes one.
  const taskOptional = useWatch({
    control,
    name: ['agent', 'where'],
    compute: ([agent, where]) =>
      isCodingAgentId(agent) && !CODING_AGENTS[agent].launch.prompt && where !== 'cloud',
  });
  // Whether the picked host is still one this workspace has. A remembered host
  // that was removed since the last visit would otherwise leave send enabled
  // with an id the API refuses. A boolean, so a refetch re-renders this only
  // when the answer flips; unknown while the list loads, which does not block.
  const { data: hostKnown } = useHosts({
    select: (hosts) => hosts.some((host) => host.id === hostId),
  });

  return {
    atVendor,
    vendor,
    hostKnown,
    taskOptional,
    disabled: atVendor ? !connected || !placed : !hostId || hostKnown === false || !placed,
    /** The draft can start on its host with nobody pressing send: the host is known, not only unrefused. */
    startsAlone: !atVendor && Boolean(hostId) && hostKnown === true && placed,
  };
}
