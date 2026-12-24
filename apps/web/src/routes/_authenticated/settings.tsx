import { SettingsContent, SettingsMain, SettingsShell } from '@oppenheimer/design-system-web';
import {
  Bot,
  Brain,
  Cloud,
  Cpu,
  Eye,
  Info,
  KeyRound,
  Mail,
  MessageCircle,
  Send,
  User,
} from '@oppenheimer/design-system-web/icons';
import { SettingsSidebar } from '@oppenheimer/frontend-web';
import { createFileRoute, Outlet } from '@tanstack/react-router';
import { HostCount } from '@/hosts/host-count/host-count';
import { WatchedCount } from '@/pull-requests/watched-count/watched-count';

/**
 * Settings: its own chrome beside the console. Under `_authenticated` for its
 * guard and no-workspace redirect; `shell: 'own'` tells that route to render
 * no `AppShell`, since the console's rail and session list are not part of
 * Settings.
 */
export const Route = createFileRoute('/_authenticated/settings')({
  component: SettingsLayout,
  staticData: { shell: 'own' },
});

/** The rows with a number: each reads its list itself, so a change re-renders the count and not the nav. */
function countOf(to: string) {
  if (to === '/settings/hosts') return <HostCount />;
  if (to === '/settings/repositories') return <WatchedCount />;
  return undefined;
}

function SettingsLayout() {
  return (
    // On a phone the nav is a strip over the page (`SettingsNav`).
    <SettingsShell className="flex-col md:flex-row">
      <SettingsSidebar
        back="/"
        groups={[
          {
            labelKey: 'account',
            items: [
              { to: '/settings/profile', icon: User, labelKey: 'profile' },
              { to: '/settings/memory', icon: Brain, labelKey: 'memory' },
              { to: '/settings/repositories', icon: Eye, labelKey: 'repositories' },
              { to: '/settings/cloud-agents', icon: Cloud, labelKey: 'cloudAgents' },
              { to: '/settings/mail', icon: Mail, labelKey: 'mail' },
              { to: '/settings/whatsapp', icon: MessageCircle, labelKey: 'whatsapp' },
              { to: '/settings/telegram', icon: Send, labelKey: 'telegram' },
            ],
          },
          {
            labelKey: 'workspace',
            items: [
              { to: '/settings/hosts', icon: Cpu, labelKey: 'hosts' },
              { to: '/settings/model-providers', icon: KeyRound, labelKey: 'modelProviders' },
            ],
          },
          {
            labelKey: 'app',
            items: [
              { to: '/settings/agents', icon: Bot, labelKey: 'agents' },
              { to: '/settings/about', icon: Info, labelKey: 'about' },
            ],
          },
        ]}
        renderCount={countOf}
      />
      <SettingsMain>
        <SettingsContent>
          <Outlet />
        </SettingsContent>
      </SettingsMain>
    </SettingsShell>
  );
}
