import { Badge } from '@oppenheimer/design-system-web';
import {
  MODEL_PROVIDER_CATALOG,
  type ModelProvider,
} from '@oppenheimer/shared/schemas/model-provider';
import { useTranslation } from 'react-i18next';
import { ModelProviderMark } from './model-provider-mark';

/**
 * A Model providers row's name: the provider's mark, its name, and a Default
 * badge on the one new bots start on.
 */
export function ModelProviderName({
  provider,
  isDefault = false,
}: {
  provider: ModelProvider;
  isDefault?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <span className="inline-flex items-center gap-2">
      <ModelProviderMark provider={provider} />
      <span className="font-medium">{MODEL_PROVIDER_CATALOG[provider].label}</span>
      {isDefault ? <Badge variant="soft">{t('settings.modelProviders.default')}</Badge> : null}
    </span>
  );
}
