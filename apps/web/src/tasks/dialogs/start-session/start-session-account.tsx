import { FieldDescription } from '@oppenheimer/design-system-web';
import type { HostEntity } from '@oppenheimer/frontend-consumer';
import { useTranslation } from 'react-i18next';

/** The claude.ai account a cloud session the host starts runs on, or that the host did not say. */
export function StartSessionAccount({ host }: { host: HostEntity }) {
  const { t } = useTranslation();
  return (
    <FieldDescription>
      {host.details.claudeAccount
        ? t('tasks.start.cloudAccount', { account: host.details.claudeAccount, host: host.name })
        : t('tasks.start.cloudAccountUnknown', { host: host.name })}
    </FieldDescription>
  );
}
