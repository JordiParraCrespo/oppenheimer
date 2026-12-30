import { FieldSelect } from '@oppenheimer/design-system-web';
import { useTranslation } from 'react-i18next';

/** One of a Voice row's selects, off while a choice is being saved. */
export function VoiceSelect({
  label,
  placeholder = label,
  value,
  options,
  disabled,
  onValueChange,
}: {
  label: string;
  placeholder?: string;
  value: string | null;
  options: { value: string; label: string }[];
  disabled: boolean;
  onValueChange: (value: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <FieldSelect
      variant="quiet"
      aria-label={label}
      value={value}
      options={options}
      placeholder={placeholder}
      searchPlaceholder={t('settings.modelProviders.voice.search')}
      emptyText={(query) => t('settings.modelProviders.voice.noMatch', { query })}
      disabled={disabled}
      onValueChange={onValueChange}
    />
  );
}
