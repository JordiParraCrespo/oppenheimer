import { SettingsListRow, SettingsListRowOpen } from '@oppenheimer/design-system-web';
import { ChevronRight } from '@oppenheimer/design-system-web/icons';
import { formatAge } from '@oppenheimer/frontend-web';
import type { BotComputerJobResponse } from '@oppenheimer/shared/schemas/bot-computer';
import { useTranslation } from 'react-i18next';

/**
 * One job the bot started: its name and command, how it stands (a tag,
 * with its exit code when it failed, and plain text once it is done) and when
 * it started. The row opens its log.
 */
export function BotComputerJobRow({
  job,
  now,
  onOpenLog,
}: {
  job: BotComputerJobResponse;
  now: number;
  onOpenLog: () => void;
}) {
  const { t } = useTranslation();
  const state =
    job.state === 'failed' && job.exitCode !== null
      ? t('bots.settings.computer.jobFailedWith', { code: job.exitCode })
      : t(`bots.settings.computer.jobState.${job.state}`);
  const done = job.state === 'succeeded';
  return (
    <SettingsListRow
      kind={done ? undefined : state}
      meta={[
        done ? state : null,
        now - new Date(job.startedAt).getTime() < 60_000
          ? t('bots.settings.computer.jobStartedNow')
          : t('bots.settings.computer.jobStarted', {
              age: formatAge(new Date(job.startedAt), now, t),
            }),
        job.reason,
      ]
        .filter(Boolean)
        .join(' · ')}
      actions={<ChevronRight aria-hidden className="size-4 text-fg-subtle" />}
    >
      <SettingsListRowOpen onClick={onOpenLog}>{job.name}</SettingsListRowOpen>
      <span className="font-mono text-fg-muted"> · {job.command}</span>
    </SettingsListRow>
  );
}
