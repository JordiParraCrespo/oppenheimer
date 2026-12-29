import { Button, HostCard } from '@oppenheimer/design-system-web';
import { Monitor, SquareTerminal } from '@oppenheimer/design-system-web/icons';
import type { HostEntity } from '@oppenheimer/frontend-consumer';
import { useFeatureFlag } from '@oppenheimer/frontend-core/react';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { HostPreferencesDialog } from '../../dialogs/host-preferences-dialog/host-preferences-dialog';
import { RemoveHostDialog } from '../../dialogs/remove-host';
import { UpdateRunnerDialog } from '../../dialogs/update-runner';
import { useHostRename } from './hooks/use-host-rename';
import { HostActionsMenu } from './host-actions-menu';
import { HostProblems } from './host-problems/host-problems';
import { HostSeen } from './host-seen';
import { cardStatusOf, type MetaPart, metaPartsOf } from './lib/host-card';
import { RenameHostForm } from './rename-host';

/**
 * One host on Settings: its dot, name and meta line, its state and when it
 * was last seen, and the ellipsis.
 *
 * An online host offers **Open terminal**: New session as a folder session
 * in the host's home with the blank terminal, started on arrival, and
 * **Desktop**: the machine's own screen, on its page (`HostDesktopScreen`).
 * Whether the host shares it is its owner's call on the host; the page says
 * how.
 *
 * Update runner asks first, in its own dialog; the row's runner version moves
 * once the runner reconnects on the new release, through the presence poll.
 *
 * The row owns what its menu opens — the inline rename and the three dialogs —
 * because the menu's content unmounts when it closes, and nothing above a row
 * reads either.
 */
export function HostRow({ host }: { host: HostEntity }) {
  const { t } = useTranslation();
  const [removing, setRemoving] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [configuring, setConfiguring] = useState(false);
  const desktopOffered = useFeatureFlag('host_desktop');
  const rename = useHostRename(host);

  const wordOf = (part: MetaPart) => {
    switch (part.kind) {
      case 'cpus':
        return t('hosts.settings.meta.cpus', { count: part.count });
      case 'claude':
        return t('hosts.settings.meta.claude', { account: part.account });
      default:
        return part.value;
    }
  };
  const status = cardStatusOf(host);

  return (
    <>
      <HostCard
        data-testid="host-card"
        status={status}
        name={host.name}
        rename={
          rename.renaming ? (
            <RenameHostForm
              defaultName={host.name}
              pending={rename.pending}
              error={rename.error}
              onSubmit={rename.save}
              onCancel={rename.cancel}
            />
          ) : undefined
        }
        meta={metaPartsOf(host).map(wordOf).join(' · ') || undefined}
        runner={
          host.runnerVersion
            ? t('hosts.settings.meta.runner', { version: host.runnerVersion })
            : undefined
        }
        state={
          status === 'running'
            ? t('hosts.settings.state.running', { count: host.details.runningSessionCount })
            : t(`hosts.settings.state.${status}`)
        }
        seen={host.online || host.lastSeenAt ? <HostSeen host={host} /> : null}
        problems={host.online ? <HostProblems key={host.runnerVersion} hostId={host.id} /> : null}
        action={
          <span className="flex flex-wrap items-center gap-2">
            {host.online ? (
              <Button
                variant="secondary"
                size="sm"
                title={t('hosts.settings.openTerminalTitle', { host: host.name })}
                render={
                  <Link
                    to="/sessions/new"
                    search={{
                      where: 'folder',
                      host: host.id,
                      path: '~',
                      agent: 'shell',
                      start: true,
                    }}
                  />
                }
              >
                <SquareTerminal />
                {t('hosts.settings.openTerminal')}
              </Button>
            ) : null}
            {host.online && desktopOffered ? (
              <Button
                variant="secondary"
                size="sm"
                render={<Link to="/settings/hosts/$hostId/desktop" params={{ hostId: host.id }} />}
              >
                <Monitor />
                {t('hosts.desktop.label')}
              </Button>
            ) : null}
            <HostActionsMenu
              name={host.name}
              online={host.online}
              onRename={rename.start}
              onSettings={() => setConfiguring(true)}
              onUpdate={() => setUpdating(true)}
              onRemove={() => setRemoving(true)}
            />
          </span>
        }
      />
      {configuring ? (
        <HostPreferencesDialog host={host} onClose={() => setConfiguring(false)} />
      ) : null}
      {updating ? <UpdateRunnerDialog host={host} onClose={() => setUpdating(false)} /> : null}
      {removing ? <RemoveHostDialog host={host} onClose={() => setRemoving(false)} /> : null}
    </>
  );
}
