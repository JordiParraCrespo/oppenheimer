import { Button, IconButton, SettingsListRow } from '@oppenheimer/design-system-web';
import { X } from '@oppenheimer/design-system-web/icons';
import type { BotMemoryFactEntity } from '@oppenheimer/frontend-consumer';
import { useDeleteBotFact } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert, formatMediumDate, useLocale } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { factRowModel } from '../lib/fact-row';
import { FactEditor } from './fact-editor';
import { FactKeptMenu } from './fact-kept-menu';
import { useFactEdit } from './hooks/use-fact-edit';

/**
 * One fact the bot remembers: the sentence, who wrote it and when, a tag when
 * it is about the person or only looked up, Edit, where it is kept, and
 * forget. Edit rewords it in place (`FactEditor`). A fact
 * another of the person's bots shared is shown muted, to read only. The row
 * owns its writes and its draft, so editing one fact re-renders that row alone.
 *
 * With `keptBy` it is a row of the account's Settings → Memory: every fact
 * there is about the reader, changed on the bot that keeps it, which its line
 * names.
 */
export function BotFactRow({
  botId,
  fact,
  keptBy,
}: {
  botId: string;
  fact: BotMemoryFactEntity;
  /** The name of the bot that keeps it, on the account's Settings → Memory. */
  keptBy?: string;
}) {
  const { t } = useTranslation();
  const locale = useLocale();
  const edit = useFactEdit(botId, fact);
  const remove = useDeleteBotFact();
  const date = formatMediumDate(fact.updatedAt, locale);
  const row = factRowModel(fact, keptBy === undefined ? { botId } : { account: true });
  const kind = row.kind && t(`bots.settings.memory.${row.kind}`);
  const meta = t(`bots.settings.memory.${row.meta}`, { date, bot: keptBy });

  if (edit.draft !== null) {
    return (
      <FactEditor
        draft={edit.draft}
        pending={edit.pending}
        error={edit.error}
        onDraftChange={edit.setDraft}
        onSave={edit.save}
        onClose={edit.close}
        onCancel={edit.cancel}
      />
    );
  }

  if (row.shared) {
    return (
      <SettingsListRow muted meta={meta} kind={kind}>
        {fact.content}
      </SettingsListRow>
    );
  }

  return (
    <>
      <SettingsListRow
        meta={meta}
        kind={kind}
        actions={
          <>
            <Button variant="ghost" size="sm" onClick={edit.start}>
              {t('bots.settings.memory.edit')}
            </Button>
            <FactKeptMenu
              fact={fact.content}
              tier={fact.tier}
              scope={fact.scope}
              keptBy={keptBy}
              disabled={edit.pending}
              onChange={edit.keep}
            />
            <IconButton
              variant="quiet"
              size="sm"
              aria-label={t('bots.settings.memory.forget', { fact: fact.content })}
              disabled={remove.isPending}
              onClick={() => remove.mutate({ id: botId, factId: fact.id })}
            >
              <X />
            </IconButton>
          </>
        }
      >
        {fact.content}
      </SettingsListRow>
      <ErrorAlert
        error={edit.error}
        fallback={t('bots.settings.memory.saveFailed')}
        onDismiss={edit.dismissError}
        className="mx-5 mb-3"
      />
      <ErrorAlert
        error={remove.error}
        fallback={t('bots.settings.memory.forgetFailed')}
        onDismiss={() => remove.reset()}
        className="mx-5 mb-3"
      />
    </>
  );
}
