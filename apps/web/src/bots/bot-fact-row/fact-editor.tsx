import { Button, Input, SettingsListRow } from '@oppenheimer/design-system-web';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import { BOT_MEMORY_FACT_MAX } from '@oppenheimer/shared/schemas/bot';
import { useTranslation } from 'react-i18next';

/** A fact's row while it is reworded in place: Enter saves, Escape closes it. */
export function FactEditor({
  draft,
  pending,
  error,
  onDraftChange,
  onSave,
  onClose,
  onCancel,
}: {
  draft: string;
  pending: boolean;
  error: Error | null;
  onDraftChange: (draft: string) => void;
  onSave: () => void;
  onClose: () => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  return (
    <SettingsListRow>
      <span className="flex flex-col gap-2">
        <Input
          value={draft}
          maxLength={BOT_MEMORY_FACT_MAX}
          aria-label={t('bots.settings.memory.fact')}
          autoFocus
          disabled={pending}
          onChange={(event) => onDraftChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              onSave();
            }
            if (event.key === 'Escape') onClose();
          }}
        />
        <span className="flex gap-2">
          <Button
            size="sm"
            pending={pending}
            pendingLabel={t('bots.settings.memory.saving')}
            disabled={!draft.trim()}
            onClick={onSave}
          >
            {t('bots.settings.memory.save')}
          </Button>
          <Button variant="ghost" size="sm" disabled={pending} onClick={onCancel}>
            {t('bots.settings.memory.cancel')}
          </Button>
        </span>
        <ErrorAlert error={error} fallback={t('bots.settings.memory.saveFailed')} />
      </span>
    </SettingsListRow>
  );
}
