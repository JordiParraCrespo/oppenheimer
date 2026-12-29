import type { AutomationDraft } from '@oppenheimer/frontend-consumer';
import {
  useCloudAgentModels,
  useCloudAgentStatus,
  useHosts,
} from '@oppenheimer/frontend-consumer/react';
import { isVendorPlace } from '@oppenheimer/shared/automations';
import { agentModels } from '../lib/agent-models';

/**
 * What Runs on offers: the hosts, whether the reader holds a key for a vendor
 * (`connected`), the vendor picked, if one is, and the models of what runs
 * there.
 */
export function useRunsOn(draft: Pick<AutomationDraft, 'place' | 'agent'>) {
  const { data: hosts = [] } = useHosts();
  const vendor = isVendorPlace(draft.place) ? draft.place : null;
  const { data: cloudStatus } = useCloudAgentStatus();
  const connected = (provider: string) =>
    cloudStatus?.providers.some((row) => row.id === provider && row.connected) ?? false;
  // A vendor's own models, once there is a key to ask with; any vendor reads the same way.
  const { data: vendorModels = [] } = useCloudAgentModels(
    vendor ?? 'cursor',
    vendor !== null && connected(vendor),
  );
  return { hosts, connected, vendor, models: vendor ? vendorModels : agentModels(draft.agent) };
}
