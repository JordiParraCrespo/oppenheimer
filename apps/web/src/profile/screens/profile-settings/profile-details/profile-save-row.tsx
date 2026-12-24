import { Button, SettingsSaveRow } from '@oppenheimer/design-system-web';
import { useTranslation } from 'react-i18next';

/**
 * The foot of the profile card: Discard and Save changes while something is
 * edited, Saved after a save until the next edit, nothing otherwise.
 */
export function ProfileSaveRow({
  isDirty,
  isPending,
  saved,
  onDiscard,
}: {
  isDirty: boolean;
  isPending: boolean;
  saved: boolean;
  onDiscard: () => void;
}) {
  const { t } = useTranslation();
  if (isDirty) {
    return (
      <SettingsSaveRow>
        <Button type="button" variant="ghost" size="sm" disabled={isPending} onClick={onDiscard}>
          {t('settings.profile.discard')}
        </Button>
        <Button
          type="submit"
          size="sm"
          pending={isPending}
          pendingLabel={t('settings.profile.saving')}
        >
          {t('settings.profile.saveChanges')}
        </Button>
      </SettingsSaveRow>
    );
  }
  if (!saved) return null;
  return <SettingsSaveRow role="status">{t('settings.profile.saved')}</SettingsSaveRow>;
}
