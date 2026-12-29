import { Button, SettingsListRow, useNow } from '@oppenheimer/design-system-web';
import { formatAge } from '@oppenheimer/frontend-web';
import type { BotComputerJobResponse } from '@oppenheimer/shared/schemas/bot-computer';
import { useTranslation } from 'react-i18next';

/**
 * One job the bot started: its name and command, how it stands (and its exit
 * code when it failed), when it started, and its log. The row reads the
 * minute clock itself, so a tick redraws the rows' ages and not the page.
 */
export function BotComputerJobRow({
  job,
  onOpenLog,
}: {
  job: BotComputerJobResponse;
  onOpenLog: () => void;
}) {
  const { t } = useTranslation();
  const now = useNow(60_000);
  const state =
    job.state === 'failed' && job.exitCode !== null
      ? t('bots.settings.computer.jobFailedWith', { code: job.exitCode })
      : t(`bots.settings.computer.jobState.${job.state}`);
  return (
    <SettingsListRow
      kind={state}
      meta={[
        now - new Date(job.startedAt).getTime() < 60_000
          ? t('bots.settings.computer.jobStartedNow')
          : t('bots.settings.computer.jobStarted', {
              age: formatAge(new Date(job.startedAt), now, t),
            }),
        job.reason,
      ]
        .filter(Boolean)
        .join(' · ')}
      actions={
        <Button variant="ghost" size="sm" onClick={onOpenLog}>
          {t('bots.settings.computer.openLog')}
        </Button>
      }
    >
      <span>{job.name}</span>
      <span className="font-mono text-fg-muted"> · {job.command}</span>
    </SettingsListRow>
  );
}
