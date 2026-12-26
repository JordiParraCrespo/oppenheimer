import { Button, EmptyState, SettingsGroup } from '@oppenheimer/design-system-web';
import { useSuspenseBotAndHosts, useUpdateBot } from '@oppenheimer/frontend-consumer/react';
import { useErrorMessage } from '@oppenheimer/frontend-core/react';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import { botProviderRunsOnHost } from '@oppenheimer/shared/schemas/bot';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BotHomeHostForm } from '@/features/bots/forms/bot-home-host-form';
import { BotRuntimeForm } from '@/features/bots/forms/bot-runtime-form';

/**
 * Home host: where the bot starts a coding session (`sessions_start`) when
 * nobody names a machine, and where its home folder lives. One of the
 * caller's hosts, each with whether it is online now (the list polls while
 * the page is up), or none, and the bot asks. Under it, where the owner's
 * turns run: in Oppenheimer, or in that home as Claude Code. Each card saves
 * on its own Save. With no host paired yet the card says so and links to
 * Add a host, and the bot can only work in Oppenheimer.
 */
export function BotHomeHost({ botId }: { botId: string }) {
  const { t } = useTranslation();
  const resolveError = useErrorMessage();
  const { bot, hosts, error } = useSuspenseBotAndHosts(botId);
  const [saved, setSaved] = useState(false);
  const save = useUpdateBot({ onSuccess: () => setSaved(true) });
  const [runtimeSaved, setRuntimeSaved] = useState(false);
  const saveRuntime = useUpdateBot({ onSuccess: () => setRuntimeSaved(true) });

  return (
    <div className="flex flex-col gap-8">
      <section className="flex flex-col gap-2.5">
        <h2 className="eyebrow m-0 px-1">{t('bots.settings.homeHost.machines')}</h2>
        <ErrorAlert error={error} fallback={t('bots.settings.homeHost.hostsFailed')} />
        {hosts.length === 0 ? (
          <SettingsGroup>
            <EmptyState compact>
              <EmptyState.Header>
                <EmptyState.Title>{t('bots.settings.homeHost.noHosts')}</EmptyState.Title>
                <EmptyState.Description>
                  {t('bots.settings.homeHost.noHostsBody')}
                </EmptyState.Description>
              </EmptyState.Header>
              <EmptyState.Content>
                <Button size="sm" render={<Link to="/settings/hosts/new" />}>
                  {t('bots.settings.homeHost.addHost')}
                </Button>
              </EmptyState.Content>
            </EmptyState>
          </SettingsGroup>
        ) : (
          <BotHomeHostForm
            hosts={hosts}
            values={{ homeHostId: bot.homeHostId }}
            pending={save.isPending}
            saved={saved}
            error={
              save.error ? resolveError(save.error, t('bots.settings.homeHost.failed')) : undefined
            }
            onSubmit={(input, onSaved) => {
              setSaved(false);
              save.mutate(
                { id: bot.id, input },
                { onSuccess: ({ homeHostId }) => onSaved({ homeHostId }) },
              );
            }}
            onDiscard={() => save.reset()}
          />
        )}
      </section>
      <section className="flex flex-col gap-2.5">
        <h2 className="eyebrow m-0 px-1">{t('bots.settings.runtime.title')}</h2>
        <BotRuntimeForm
          values={{ runtime: bot.runtime }}
          hasHomeHost={bot.homeHostId !== null}
          providerRunsOnHost={botProviderRunsOnHost(bot.provider)}
          pending={saveRuntime.isPending}
          saved={runtimeSaved}
          error={
            saveRuntime.error
              ? resolveError(saveRuntime.error, t('bots.settings.runtime.failed'))
              : undefined
          }
          onSubmit={(input, onSaved) => {
            setRuntimeSaved(false);
            saveRuntime.mutate(
              { id: bot.id, input },
              { onSuccess: ({ runtime }) => onSaved({ runtime }) },
            );
          }}
          onDiscard={() => saveRuntime.reset()}
        />
      </section>
    </div>
  );
}
