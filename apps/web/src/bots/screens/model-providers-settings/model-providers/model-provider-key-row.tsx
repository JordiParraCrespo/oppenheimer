import { SettingsListRow } from '@oppenheimer/design-system-web';
import { useTranslation } from 'react-i18next';
import type { ModelProviderKeyNote } from './lib/model-provider-key-note';
import { ModelProviderKeyActions } from './model-provider-key-actions';
import { ModelProviderKeyStatus } from './model-provider-key-status';

/** One of a provider's several keys, under the provider's row: its place, how it stands, Remove and Replace. */
export function ModelProviderKeyRow({
  id,
  number,
  providerLabel,
  hint,
  spent,
  note,
  unavailableReason,
  removing,
  onRemove,
  onReplace,
}: {
  /** What the provider row's chevron names as the rows it opens. */
  id: string;
  number: number;
  providerLabel: string;
  hint: string;
  spent: boolean;
  note: ModelProviderKeyNote;
  unavailableReason?: string;
  removing: boolean;
  onRemove: () => void;
  onReplace: () => void;
}) {
  const { t } = useTranslation();
  return (
    <SettingsListRow
      id={id}
      align="center"
      className="pl-12"
      data-testid="model-provider-key"
      kind={<ModelProviderKeyStatus hint={hint} spent={spent} />}
      meta={t(`settings.modelProviders.${note}`)}
      actions={
        <ModelProviderKeyActions
          label={providerLabel}
          hint={hint}
          unavailableReason={unavailableReason}
          removing={removing}
          onRemove={onRemove}
          onReplace={onReplace}
        />
      }
    >
      {t('settings.modelProviders.keyNumber', { number })}
    </SettingsListRow>
  );
}
