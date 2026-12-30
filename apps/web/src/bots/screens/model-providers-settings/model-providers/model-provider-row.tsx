import { SettingsListRow } from '@oppenheimer/design-system-web';
import { MODEL_PROVIDER_KEYS_MAX } from '@oppenheimer/shared/schemas/bot';
import { isBotProvider, MODEL_PROVIDER_CATALOG } from '@oppenheimer/shared/schemas/model-provider';
import { useTranslation } from 'react-i18next';
import type { ModelProviderKeyTarget } from '../../../lib/model-provider-key-target';
import { modelProviderKeyNotes } from './lib/model-provider-key-note';
import { editTargetOf, type ModelProviderRowModel, signsIn } from './lib/provider-keys';
import { ModelProviderActions } from './model-provider-actions';
import { ModelProviderKeyRow } from './model-provider-key-row';
import { ModelProviderKeysToggle } from './model-provider-keys-toggle';
import { ModelProviderName } from './model-provider-name';
import { ModelProviderStatus } from './model-provider-status';
import { PlacesUsageLine } from './places-usage-line';

/**
 * One provider: its mark and name, what it serves, how it is connected and
 * what the row offers. With more than one key, each is a row of its own under
 * it, in the order a call tries them, folded under a chevron on this row
 * until it is `expanded`.
 */
export function ModelProviderRow({
  row,
  expanded,
  onExpandedChange,
  unavailableReason,
  makingDefault,
  defaultBusy,
  removing,
  isRemovingKey,
  onMakeDefault,
  onRemove,
  onRemoveKey,
  onEdit,
}: {
  row: ModelProviderRowModel;
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
  /** Why no key can be stored on this server; none where one can. */
  unavailableReason?: string;
  /** This row's Make default is in flight. */
  makingDefault: boolean;
  /** Any row's Make default is in flight. */
  defaultBusy: boolean;
  removing: boolean;
  isRemovingKey: (keyId: string) => boolean;
  onMakeDefault: () => void;
  onRemove: () => void;
  onRemoveKey: (keyId: string) => void;
  onEdit: (target: ModelProviderKeyTarget) => void;
}) {
  const { t } = useTranslation();
  const { provider, configured, keys } = row;
  const { label } = MODEL_PROVIDER_CATALOG[provider];
  const signIn = signsIn(row);
  const perKey = !signIn && keys.length > 1;
  const notes = modelProviderKeyNotes(keys);
  const keyRowId = (keyId: string) => `model-provider-key-${keyId}`;

  return (
    <>
      <SettingsListRow
        align="center"
        data-testid="model-provider"
        meta={
          provider === 'google_places' && configured ? (
            <>
              {t(`settings.modelProviders.providers.${provider}`)}
              <PlacesUsageLine />
            </>
          ) : (
            t(`settings.modelProviders.providers.${provider}`)
          )
        }
        kind={
          <ModelProviderStatus signIn={signIn} hint={configured ? row.keyHint : null} keys={keys} />
        }
        actions={
          <>
            {perKey ? (
              <ModelProviderKeysToggle
                label={label}
                expanded={expanded}
                controls={keys.map((key) => keyRowId(key.id)).join(' ')}
                onExpandedChange={onExpandedChange}
              />
            ) : null}
            <ModelProviderActions
              label={label}
              signIn={signIn}
              configured={configured}
              isDefault={row.isDefault}
              runsBots={isBotProvider(provider)}
              unavailableReason={unavailableReason}
              makingDefault={makingDefault}
              defaultBusy={defaultBusy}
              removing={removing}
              keyCount={keys.length}
              canAddKey={!signIn && configured && keys.length < MODEL_PROVIDER_KEYS_MAX}
              onMakeDefault={onMakeDefault}
              onRemove={onRemove}
              onEdit={() => onEdit(editTargetOf(row))}
              onAddKey={() => onEdit({ mode: 'add', provider })}
            />
          </>
        }
      >
        <ModelProviderName provider={provider} isDefault={row.isDefault} />
      </SettingsListRow>
      {perKey && expanded
        ? keys.map((key, index) => (
            <ModelProviderKeyRow
              key={key.id}
              id={keyRowId(key.id)}
              number={index + 1}
              providerLabel={label}
              hint={key.keyHint}
              spent={key.spentAt !== null}
              note={notes.get(key.id) ?? 'keyNext'}
              unavailableReason={unavailableReason}
              removing={isRemovingKey(key.id)}
              onRemove={() => onRemoveKey(key.id)}
              onReplace={() =>
                onEdit({ mode: 'replace', provider, keyId: key.id, hint: key.keyHint })
              }
            />
          ))
        : null}
    </>
  );
}
