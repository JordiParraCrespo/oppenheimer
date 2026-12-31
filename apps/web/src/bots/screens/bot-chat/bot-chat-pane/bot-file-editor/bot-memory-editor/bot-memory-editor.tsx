import { Button, Callout, FileEditorNote, FileEditorPaper } from '@oppenheimer/design-system-web';
import { Info } from '@oppenheimer/design-system-web/icons';
import { useSuspenseBotMemory } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import { BOT_MEMORY_FACT_MAX } from '@oppenheimer/shared/schemas/bot';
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
import { useMemoryKeys } from './hooks/use-memory-keys';
import { useMemoryLines } from './hooks/use-memory-lines';

/**
 * `MEMORY.md`: what the bot remembers, open beside its chat as one document.
 * It is not a file, nor the `MEMORY.md` a bot on its host keeps in its home:
 * each line is a fact, and a save changes, adds and forgets only those the
 * person touched.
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
  useMemoryKeys(memory, lines);
  const [clearing, setClearing] = useState(false);
  const menu = useRef<HTMLButtonElement>(null);
  const own = facts.filter((fact) => !fact.isSharedWith(botId)).length;

  const saved = memory.dirty
    ? t('bots.settings.instructions.unsaved')
    : t('bots.chat.file.memory.saved', { count: facts.length });

  return (
    <>
      <BotFileHead
        file="memory"
        pane={pane}
        state={care.doing ?? saved}
        canSave={memory.dirty && !memory.tooLong && memory.settling === null}
        saving={memory.saving}
        onSave={() => memory.save(null)}
      >
        <BotFileMenu
          trigger={menu}
          onDiscard={memory.dirty && !memory.saving ? memory.discard : undefined}
        >
          <BotMemoryMenu
            care={care}
            unsaved={memory.dirty}
            onClear={own > 0 ? () => setClearing(true) : undefined}
          />
        </BotFileMenu>
      </BotFileHead>
      <BotMemoryToolbar part={lines.part} onAdd={() => lines.add()} onMove={lines.move} />
      <ErrorAlert
        error={error}
        fallback={t('bots.settings.memory.loadFailed')}
        className="m-3 shrink-0"
      />
      {memory.refused ? (
        <BotMemoryConflict
          count={memory.outdated.length}
          saving={memory.saving}
          settling={memory.settling}
          onKeepMine={memory.tooLong ? undefined : () => void memory.keepMine()}
          onTakeNew={() => void memory.takeNew()}
        />
      ) : null}
      {memory.tooLong ? (
        <Callout tone="danger" role="alert" className="m-3 shrink-0">
          {t('bots.chat.file.memory.someTooLong', { max: BOT_MEMORY_FACT_MAX })}
        </Callout>
      ) : null}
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
      <ErrorAlert
        error={care.unread}
        fallback={t('bots.settings.memory.dream.loadFailed')}
        action={
          <Button variant="secondary" size="sm" onClick={care.readAgain}>
            {t('common.retry')}
          </Button>
        }
        className="m-3 shrink-0"
      />
      <FileEditorPaper>
        <FileEditorNote icon={<Info aria-hidden />} title={t('bots.chat.file.about.title')}>
          {t('bots.chat.file.about.memory', { name: botName })}
        </FileEditorNote>
        <BotMemoryPaper
          botId={botId}
          botName={botName}
          rows={memory.rows}
          outdated={memory.outdated}
          lines={lines}
        />
      </FileEditorPaper>
      {clearing ? (
        <ClearMemoryDialog
          botId={botId}
          count={own}
          onCleared={memory.cleared}
          onClose={() => setClearing(false)}
        />
      ) : null}
    </>
  );
}
