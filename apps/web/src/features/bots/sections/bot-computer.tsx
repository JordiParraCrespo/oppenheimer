import {
  Button,
  Callout,
  SettingsGroup,
  SettingsListRow,
  useNow,
} from '@oppenheimer/design-system-web';
import { type BotComputerTarget, botComputerFolders } from '@oppenheimer/frontend-consumer';
import { useSuspenseBotComputer } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BotComputerFolderCard } from '@/features/bots/components/bot-computer-folder';
import { BotComputerJobRow } from '@/features/bots/components/bot-computer-job-row';
import { BotComputerUnavailable } from '@/features/bots/components/bot-computer-unavailable';
import { BotComputerFileDialog } from '@/features/bots/dialogs/bot-computer-file';

/**
 * The bot's computer: the jobs it started in its home, then its files by top
 * folder, each opening to read. Read off the host on open and on Refresh;
 * a bot whose turns do not run on a host, a home not made yet, an offline
 * host and a runner too old each say why and what to do.
 */
export function BotComputer({ botId }: { botId: string }) {
  const { t } = useTranslation();
  const { data: computer, error, refetch, isFetching } = useSuspenseBotComputer(botId);
  const [open, setOpen] = useState<{ target: BotComputerTarget; title: string } | null>(null);
  const now = useNow(60_000);

  const refresh = (
    <Button
      variant="secondary"
      size="sm"
      pending={isFetching}
      pendingLabel={t('bots.settings.computer.refreshing')}
      onClick={() => void refetch()}
    >
      {t('bots.settings.computer.refresh')}
    </Button>
  );

  if (computer.state !== 'listed') {
    return (
      <div className="flex flex-col gap-3">
        <ErrorAlert error={error} fallback={t('bots.settings.computer.failed')} />
        {computer.state === 'not_on_host' ? (
          <BotComputerUnavailable
            title={t('bots.settings.computer.notOnHost')}
            description={t('bots.settings.computer.notOnHostBody')}
          >
            <Button
              variant="secondary"
              size="sm"
              render={<Link to="/bots/$botId/settings/home-host" params={{ botId }} />}
            >
              {t('bots.settings.computer.openHomeHost')}
            </Button>
          </BotComputerUnavailable>
        ) : computer.state === 'not_laid_out' ? (
          <BotComputerUnavailable
            title={t('bots.settings.computer.notLaidOut')}
            description={t('bots.settings.computer.notLaidOutBody')}
          >
            <Button
              variant="secondary"
              size="sm"
              render={<Link to="/bots/$botId" params={{ botId }} />}
            >
              {t('bots.settings.computer.openChat')}
            </Button>
          </BotComputerUnavailable>
        ) : (
          <BotComputerUnavailable
            title={t(
              `bots.settings.computer.${computer.state === 'host_offline' ? 'hostOffline' : 'notSupported'}`,
            )}
            description={t(
              `bots.settings.computer.${computer.state === 'host_offline' ? 'hostOfflineBody' : 'notSupportedBody'}`,
            )}
          >
            {refresh}
          </BotComputerUnavailable>
        )}
      </div>
    );
  }

  const folders = botComputerFolders(computer.entries);
  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-3">
        <ErrorAlert error={error} fallback={t('bots.settings.computer.failed')} />
        <div className="flex justify-end">{refresh}</div>
      </div>
      <section className="flex flex-col gap-2.5">
        <h2 className="eyebrow m-0 px-1">{t('bots.settings.computer.jobs')}</h2>
        <SettingsGroup>
          {computer.jobs.length === 0 ? (
            <SettingsListRow>
              <span className="text-fg-muted">{t('bots.settings.computer.noJobs')}</span>
            </SettingsListRow>
          ) : (
            computer.jobs.map((job) => (
              <BotComputerJobRow
                key={job.id}
                job={job}
                now={now}
                onOpenLog={() =>
                  setOpen({ target: { kind: 'job', jobId: job.id }, title: job.name })
                }
              />
            ))
          )}
        </SettingsGroup>
      </section>
      <section className="flex flex-col gap-5">
        <h2 className="eyebrow m-0 px-1">{t('bots.settings.computer.files')}</h2>
        {computer.truncated ? <Callout>{t('bots.settings.computer.truncated')}</Callout> : null}
        {folders.map((folder) => (
          <BotComputerFolderCard
            key={folder.name}
            folder={folder}
            onOpen={(path) => setOpen({ target: { kind: 'file', path }, title: path })}
          />
        ))}
      </section>
      {open ? (
        <BotComputerFileDialog
          botId={botId}
          target={open.target}
          title={open.title}
          onClose={() => setOpen(null)}
        />
      ) : null}
    </div>
  );
}
