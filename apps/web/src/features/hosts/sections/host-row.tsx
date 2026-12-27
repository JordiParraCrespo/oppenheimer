import { Button, HostCard } from '@oppenheimer/design-system-web';
import { Monitor, SquareTerminal } from '@oppenheimer/design-system-web/icons';
import type { HostEntity } from '@oppenheimer/frontend-consumer';
import { useRenameHost } from '@oppenheimer/frontend-consumer/react';
import { useErrorMessage, useFeatureFlag } from '@oppenheimer/frontend-core/react';
import { notifySuccess, RelativeTime } from '@oppenheimer/frontend-web';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { HostActionsMenu } from '../components/host-actions-menu';
import { HostPreferencesDialog } from '../dialogs/host-preferences';
import { RemoveHostDialog } from '../dialogs/remove-host';
import { UpdateRunnerDialog } from '../dialogs/update-runner';
import { RenameHostForm } from '../forms/rename-host';
import { cardStatusOf, type MetaPart, metaPartsOf } from '../lib/host-card';
import { HostProblems } from './host-problems';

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
  const [renaming, setRenaming] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [configuring, setConfiguring] = useState(false);
  const desktopOffered = useFeatureFlag('host_desktop');
  const resolveError = useErrorMessage();
  const rename = useRenameHost({
    onSuccess: (renamed) => {
      setRenaming(false);
      notifySuccess('hostRenamed', { name: renamed.name });
    },
  });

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
          renaming ? (
            <RenameHostForm
              defaultName={host.name}
              pending={rename.isPending}
              error={
                rename.error
                  ? resolveError(rename.error, t('hosts.settings.renameFailed')).message
                  : undefined
              }
              onSubmit={(name) => rename.mutate({ id: host.id, name })}
              onCancel={() => {
                rename.reset();
                setRenaming(false);
              }}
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
        // The frame's words: "connected" while the link is up, "last seen 2
        // days ago" once it is not, nothing for a host that never connected.
        // The minute tick lives in RelativeTime and redraws only this line.
        seen={
          host.online ? (
            t('hosts.settings.seen.connected')
          ) : host.lastSeenAt ? (
            <RelativeTime date={host.lastSeenAt}>
              {(when) =>
                t('hosts.settings.seen.lastSeen', { when: when ?? t('hosts.settings.seen.now') })
              }
            </RelativeTime>
          ) : null
        }
        problems={host.online ? <HostProblems key={host.runnerVersion} hostId={host.id} /> : null}
        action={
          <span className="flex items-center gap-2">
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
              onRename={() => setRenaming(true)}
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
