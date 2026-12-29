import { Button, SettingsListRow } from '@oppenheimer/design-system-web';
import { ExternalLink } from '@oppenheimer/design-system-web/icons';
import type { HostEntity, TelegramAccountEntity } from '@oppenheimer/frontend-consumer';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ConnectTelegramBotDialog } from '../../dialogs/connect-telegram-bot/connect-telegram-bot';
import { DisconnectTelegramBotDialog } from '../../dialogs/disconnect-telegram-bot';
import { accountHandle } from './lib/account-handle';
import { TelegramStatus } from './telegram-status';

/**
 * One connected bot: its name over its `@username`, its name on Telegram and
 * its host; a tag only while it is not connected; Open in Telegram once its
 * username is known, Connect again with a new token once the token is gone,
 * and Disconnect.
 * The row owns which dialog is open; each dialog owns its write.
 */
export function TelegramAccountRow({
  account,
  hosts,
}: {
  account: TelegramAccountEntity;
  hosts: readonly HostEntity[];
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState<'reconnect' | 'disconnect' | null>(null);
  const hostName = hosts.find((host) => host.id === account.hostId)?.name ?? null;
  const connected = account.hostOnline && account.status === 'connected';
  const meta = [
    connected ? t('settings.telegram.status.connected') : null,
    accountHandle(account, t),
    account.displayName,
    t('settings.telegram.onHost', { host: hostName ?? t('settings.telegram.unknownHost') }),
    account.statusReason,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <>
      <SettingsListRow
        align="center"
        data-testid="telegram-account"
        meta={meta}
        kind={
          connected ? undefined : (
            <TelegramStatus status={account.status} hostOnline={account.hostOnline} />
          )
        }
        actions={
          <>
            <Button
              size="sm"
              variant="ghost"
              aria-label={t('settings.telegram.disconnectLabel', { label: account.label })}
              onClick={() => setOpen('disconnect')}
            >
              {t('settings.telegram.disconnect')}
            </Button>
            {account.link && !account.needsToken ? (
              <Button
                size="sm"
                variant="ghost"
                nativeButton={false}
                render={<a href={account.link} target="_blank" rel="noopener noreferrer" />}
              >
                <ExternalLink />
                {t('settings.telegram.open')}
              </Button>
            ) : null}
            {account.needsToken && account.hostOnline ? (
              <Button size="sm" variant="secondary" onClick={() => setOpen('reconnect')}>
                {t('settings.telegram.connectAgain')}
              </Button>
            ) : null}
          </>
        }
      >
        {account.label}
      </SettingsListRow>
      {open === 'reconnect' ? (
        <ConnectTelegramBotDialog
          hosts={hosts}
          reconnect={{ hostId: account.hostId, label: account.label }}
          onClose={() => setOpen(null)}
        />
      ) : null}
      {open === 'disconnect' ? (
        <DisconnectTelegramBotDialog account={account} onClose={() => setOpen(null)} />
      ) : null}
    </>
  );
}
