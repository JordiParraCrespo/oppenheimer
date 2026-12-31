import { FileEditorNote, FileEditorPaper } from '@oppenheimer/design-system-web';
import { Info } from '@oppenheimer/design-system-web/icons';
import { useSuspenseBotMemory } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ClearMemoryDialog } from '../../../../../dialogs/clear-memory';
import { BotFileHead, type BotFilePane } from '../bot-file-head';
import { BotFileMenu } from '../bot-file-menu';
import { BotMemoryToolbar } from '../bot-memory-toolbar';
import { BotMemoryConflict } from './bot-memory-conflict';
import { BotMemoryMenu } from './bot-memory-menu';
import { BotMemoryPaper } from './bot-memory-paper';
import { useMemoryCare } from './hooks/use-memory-care';
import { useMemoryDraft } from './hooks/use-memory-draft';
import { useMemoryLines } from './hooks/use-memory-lines';

/**
 * `MEMORY.md`: what the bot remembers, open beside its chat as one document.
 * There is no such file; each line is a fact, and a save changes, adds and
 * forgets only those the person touched.
 */
export function BotMemoryEditor({
  botId,
  botName,
  ...pane
}: BotFilePane & { botId: string; botName: string }) {
  const { t } = useTranslation();
  const { data: facts, error } = useSuspenseBotMemory(botId);
  const memory = useMemoryDraft(botId, facts);
  const lines = useMemoryLines(memory, botId);
  const care = useMemoryCare(botId);
  const [clearing, setClearing] = useState(false);
  const menu = useRef<HTMLButtonElement>(null);
  const own = facts.filter((fact) => !fact.isSharedWith(botId)).length;

  return (
    <>
      <BotFileHead
        file="memory"
        pane={pane}
        state={
          memory.dirty
            ? t('bots.settings.instructions.unsaved')
            : t('bots.chat.file.memory.saved', { count: facts.length })
        }
        canSave={memory.dirty && !memory.over}
        saving={memory.saving}
        onSave={memory.save}
      >
        <BotFileMenu
          trigger={menu}
          onDiscard={memory.dirty && !memory.saving ? memory.discard : undefined}
        >
          <BotMemoryMenu care={care} onClear={own > 0 ? () => setClearing(true) : undefined} />
        </BotFileMenu>
      </BotFileHead>
      <BotMemoryToolbar part={lines.part} onAdd={() => lines.add()} onMove={lines.move} />
      <ErrorAlert
        error={error}
        fallback={t('bots.settings.memory.loadFailed')}
        className="m-3 shrink-0"
      />
      {memory.conflict === null ? null : (
        <BotMemoryConflict
          botName={botName}
          count={memory.conflict}
          onKeepMine={memory.keepMine}
          onTakeNew={memory.takeNew}
        />
      )}
      <ErrorAlert
        error={memory.error}
        fallback={t('bots.chat.file.memory.saveFailed')}
        onDismiss={memory.dismissError}
        className="m-3 shrink-0"
      />
      {care.failure ? (
        <ErrorAlert
          error={care.failure.error}
          fallback={care.failure.fallback}
          onDismiss={care.failure.dismiss}
          className="m-3 shrink-0"
        />
      ) : null}
      <FileEditorPaper>
        <FileEditorNote icon={<Info aria-hidden />} title={t('bots.chat.file.about.title')}>
          {t('bots.chat.file.about.memory', { name: botName })}
        </FileEditorNote>
        <BotMemoryPaper botId={botId} botName={botName} rows={memory.rows} lines={lines} />
      </FileEditorPaper>
      {clearing ? (
        <ClearMemoryDialog botId={botId} count={own} onClose={() => setClearing(false)} />
      ) : null}
    </>
  );
}
