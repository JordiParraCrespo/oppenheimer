import { SettingsTitle } from '@oppenheimer/design-system-web';
import { QueryState } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { WhatsappNumber } from '../whatsapp-number/whatsapp-number';
import { WhatsappNumberSkeleton } from '../whatsapp-number/whatsapp-number-skeleton';

/**
 * Settings → WhatsApp → one number: who answers on it, the number's default
 * bot first, then each group and person it has seen.
 */
export function WhatsappNumberScreen({ accountId }: { accountId: string }) {
  const { t } = useTranslation();
  return (
    <>
      <SettingsTitle title={t('settings.whatsapp.chats.pageTitle')} />
      <QueryState>
        <QueryState.Pending>
          <WhatsappNumberSkeleton />
        </QueryState.Pending>
        <QueryState.Error fallback={t('settings.whatsapp.loadFailed')} />
        <QueryState.Data>
          <WhatsappNumber accountId={accountId} />
        </QueryState.Data>
      </QueryState>
    </>
  );
}
