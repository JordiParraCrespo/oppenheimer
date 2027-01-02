import { ActivityPanelRow, IconButton } from '@oppenheimer/design-system-web';
import { X } from '@oppenheimer/design-system-web/icons';
import type { BotToolGrant } from '@oppenheimer/frontend-consumer';
import { useDeleteBotToolGrant } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';

/** One standing yes, for one tool on one thing; removed, the next such call asks again. */
export function BotPanelGrant({
  botId,
  grant,
  onRemoved,
}: {
  botId: string;
  grant: BotToolGrant;
  onRemoved: () => void;
}) {
  const { t } = useTranslation();
  const remove = useDeleteBotToolGrant({ onSuccess: onRemoved });
  const label = t('bots.settings.permissions.removeGrant', {
    tool: grant.tool,
    subject: grant.subjectLabel,
  });

  return (
    <div>
      <div className="flex items-center">
        <ActivityPanelRow className="flex-1" note={<span className="font-mono">{grant.tool}</span>}>
          {grant.subjectLabel}
        </ActivityPanelRow>
        <IconButton
          variant="quiet"
          size="sm"
          aria-label={label}
          title={label}
          disabled={remove.isPending}
          focusableWhenDisabled
          onClick={() => remove.mutate({ id: botId, grantId: grant.id })}
        >
          <X />
        </IconButton>
      </div>
      <ErrorAlert
        error={remove.error}
        fallback={t('bots.settings.permissions.saveFailed')}
        onDismiss={() => remove.reset()}
      />
    </div>
  );
}
