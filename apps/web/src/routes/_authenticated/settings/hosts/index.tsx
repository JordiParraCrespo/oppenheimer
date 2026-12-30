import { createFileRoute } from '@tanstack/react-router';
import { HostsSettingsScreen } from '@/hosts/screens/hosts-settings/hosts-settings';

/**
 * Settings → Hosts: the machines the workspace's sessions run on. Add host
 * opens inside Settings, at `/settings/hosts/new`.
 */
export const Route = createFileRoute('/_authenticated/settings/hosts/')({
  component: HostsSettingsScreen,
});
