import { SettingsGroup, SettingsHeading } from '@oppenheimer/design-system-web';
import {
  useSetDefaultModelProvider,
  useSuspenseModelProviders,
} from '@oppenheimer/frontend-consumer/react';
import { useDeploymentCapabilities } from '@oppenheimer/frontend-core/react';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import { isBotProvider } from '@oppenheimer/shared/schemas/model-provider';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChatgptLoginDialog } from '../../../dialogs/chatgpt-login/chatgpt-login';
import { ModelProviderKeyDialog } from '../../../dialogs/model-provider-key/model-provider-key';
import type { ModelProviderKeyTarget } from '../../../lib/model-provider-key-target';
import { useExpandedProviders } from './hooks/use-expanded-providers';
import { useRemoveKey } from './hooks/use-remove-key';
import { groupModelProviders } from './lib/model-provider-groups';
import { ModelProviderRow } from './model-provider-row';

/**
 * The providers, bots', voice-only ones (Groq, ElevenLabs) and a bot's tools' (Google Places), in two cards: Connected (a key or a sign-in) above, Not
 * connected below, each headed by how many it holds and in catalog order
 * within; a card with none is left out. One row each: the provider's mark and
 * name, what it serves, the key's last four characters behind a green check,
 * and Add key or Replace and Remove. The one new bots start on carries a
 * Default badge; another bot provider with a key offers Make default (a
 * voice-only one never does: no bot runs on it). A key provider takes up to
 * `MODEL_PROVIDER_KEYS_MAX` keys (Add key): a call runs on the first that is
 * not out of credit and moves to the next when one runs out. With more than
 * one, each key is a row of its own under the provider's, in that order,
 * with its own Remove and Replace, and a key out of credit says so; the rows
 * are folded under a chevron on the provider's row until it is opened. The
 * key is typed in a dialog and never comes back. ChatGPT takes no key: its row
 * signs in to a ChatGPT subscription (Connect ChatGPT, Sign in again,
 * Disconnect), and says which account by its last characters. Read under
 * Suspense, in the screen's `QueryState`. A server with no sealing key can
 * store none, so the key and sign-in buttons are drawn disabled, the screen's
 * warning as their reason.
 */
export function ModelProviders() {
  const { t } = useTranslation();
  const { data: providers, error } = useSuspenseModelProviders();
  const { data: deployment } = useDeploymentCapabilities();
  const [editing, setEditing] = useState<ModelProviderKeyTarget | null>(null);
  const { isExpanded, setExpanded } = useExpandedProviders();
  const removal = useRemoveKey();
  const makeDefault = useSetDefaultModelProvider();
  const groups = groupModelProviders(providers);
  const unavailableReason =
    deployment !== undefined && !deployment.bot_providers
      ? t('settings.modelProviders.unavailable')
      : undefined;

  return (
    <>
      <ErrorAlert error={error} fallback={t('settings.modelProviders.loadFailed')} />
      <ErrorAlert
        error={removal.whole.error}
        fallback={t('settings.modelProviders.removeFailed')}
        onDismiss={() => removal.whole.reset()}
      />
      <ErrorAlert
        error={removal.one.error}
        fallback={t('settings.modelProviders.removeFailed')}
        onDismiss={() => removal.one.reset()}
      />
      <ErrorAlert
        error={makeDefault.error}
        fallback={t('settings.modelProviders.makeDefaultFailed')}
        onDismiss={() => makeDefault.reset()}
      />
      {groups.map(({ id, rows }) => (
        <section
          key={id}
          aria-labelledby={`model-providers-${id}`}
          className="flex flex-col gap-2.5"
        >
          <SettingsHeading id={`model-providers-${id}`}>
            {t(`settings.modelProviders.groups.${id}`)}
            <span className="ml-2 font-normal text-fg-subtle">{rows.length}</span>
          </SettingsHeading>
          <SettingsGroup>
            {rows.map((row) => (
              <ModelProviderRow
                key={row.provider}
                row={row}
                expanded={isExpanded(row.provider)}
                onExpandedChange={(next) => setExpanded(row.provider, next)}
                unavailableReason={unavailableReason}
                makingDefault={makeDefault.isPending && makeDefault.variables === row.provider}
                defaultBusy={makeDefault.isPending}
                removing={removal.isRemoving(row)}
                isRemovingKey={removal.isRemovingKey}
                onMakeDefault={() => {
                  if (isBotProvider(row.provider)) makeDefault.mutate(row.provider);
                }}
                onRemove={() => removal.remove(row)}
                onRemoveKey={(keyId) => removal.one.mutate({ provider: row.provider, keyId })}
                onEdit={setEditing}
              />
            ))}
          </SettingsGroup>
        </section>
      ))}
      {editing?.provider === 'chatgpt' ? (
        <ChatgptLoginDialog onClose={() => setEditing(null)} />
      ) : null}
      {editing && editing.provider !== 'chatgpt' ? (
        <ModelProviderKeyDialog target={editing} onClose={() => setEditing(null)} />
      ) : null}
    </>
  );
}
