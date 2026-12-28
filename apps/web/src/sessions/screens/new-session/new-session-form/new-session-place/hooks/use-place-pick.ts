import type { HostCloudAgentId } from '@oppenheimer/shared/agents';
import type { CloudAgentProviderId } from '@oppenheimer/shared/schemas/cloud-agent';
import type { SessionPlace } from '@oppenheimer/shared/schemas/session';
import { useController, useWatch } from 'react-hook-form';
import { engineFor, engineForPlace, pickedEnvironment } from '../../../../../lib/session-options';
import { useNewSessionDraft } from '../../hooks/use-new-session-form';

/**
 * The place the draft holds, and picking another. A place is picked with the
 * engine it takes (`engineForPlace`): a host's cloud keeps Claude Code or
 * Codex and brings Claude Code in place of any other, and a host-cloud row
 * brings its own agent.
 *
 * A vendor's cloud runs the vendor's own agent, so it is the agent chip's too
 * (`NewSessionAgent`): the draft keeps the host, folder and host agent as they
 * were, and a host place picked from the cloud puts them back.
 */
export function usePlacePick() {
  const { control, getValues, setValue } = useNewSessionDraft();
  const { field: host } = useController({ control, name: 'hostId' });
  const { field: where } = useController({ control, name: 'where' });
  const { field: cloudProvider } = useController({ control, name: 'cloudProvider' });
  // The Codex environment picked on the chosen host names the chip.
  const environment = useWatch({
    control,
    name: ['codexEnvironment', 'hostId'],
    compute: ([pick, on]) => pickedEnvironment(pick, on)?.label ?? null,
  });
  // The engine names the place only while it is a host's cloud ("Codex
  // cloud"), so an engine picked anywhere else does not redraw this chip.
  const cloudAgent = useWatch({
    control,
    name: ['where', 'agent'],
    compute: ([place, picked]) => (place === 'cloud' ? picked : null),
  });

  /** Only when leaving a vendor: a write wakes every chip that watches it. */
  function leaveVendor() {
    if (cloudProvider.value !== null) cloudProvider.onChange(null);
  }

  function pickPlace(place: SessionPlace) {
    leaveVendor();
    const [agent, model] = getValues(['agent', 'model']);
    const engine = engineForPlace({ where: place, cloudProvider: null }, { agent, model });
    if (engine.agent !== agent) {
      setValue('agent', engine.agent);
      setValue('model', engine.model);
    }
    where.onChange(place);
  }

  /** A host-cloud row's pick: the host, the cloud place, and that agent with its default model. */
  function pickHostCloud(hostId: string, agent: HostCloudAgentId) {
    leaveVendor();
    if (hostId !== host.value) host.onChange(hostId);
    if (getValues('agent') !== agent) {
      const engine = engineFor(agent);
      setValue('agent', engine.agent);
      setValue('model', engine.model);
    }
    where.onChange('cloud');
  }

  function pickVendor(provider: CloudAgentProviderId) {
    cloudProvider.onChange(provider);
    where.onChange('cloud');
  }

  return {
    hostId: host.value,
    place: where.value,
    cloudProvider: cloudProvider.value,
    cloudAgent,
    environment,
    pickHost: host.onChange,
    pickPlace,
    pickHostCloud,
    pickVendor,
  };
}
