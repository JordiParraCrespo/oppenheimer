import { Callout, SettingsTitle } from '@oppenheimer/design-system-web';
import { QueryState } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { WhatsappAccounts } from './whatsapp-accounts';
import { WhatsappAccountsSkeleton } from './whatsapp-accounts-skeleton';

/**
 * Settings → WhatsApp: the reader's own numbers, each a WhatsApp linked
 * device held by the runner on one of their hosts, whose chats their bots
 * read and write in.
 */
export function WhatsappSettingsScreen() {
  const { t } = useTranslation();
  return (
    <>
      <SettingsTitle title={t('settings.whatsapp.title')} />
      {/* Always drawn, so it sits outside the read and never pushes the list
          down when it lands. */}
      <Callout className="mb-4">{t('settings.whatsapp.risk')}</Callout>
      <QueryState>
        <QueryState.Pending>
          <WhatsappAccountsSkeleton />
        </QueryState.Pending>
        <QueryState.Error fallback={t('settings.whatsapp.loadFailed')} />
        <QueryState.Data>
          <WhatsappAccounts />
        </QueryState.Data>
      </QueryState>
    </>
  );
}
