import type { EditorView } from '@codemirror/view';
import { FileEditorToolbar, IconButton } from '@oppenheimer/design-system-web';
import { Bold, Italic, List, ListOrdered, Pilcrow } from '@oppenheimer/design-system-web/icons';
import { useTranslation } from 'react-i18next';
import { setBlock, toggleInline } from './lib/markdown-commands';

const STYLES = [
  { id: 'bold', run: toggleInline('bold'), mark: <Bold /> },
  { id: 'italic', run: toggleInline('italic'), mark: <Italic /> },
  { id: 'h1', run: setBlock('h1'), mark: 'H1' },
  { id: 'h2', run: setBlock('h2'), mark: 'H2' },
  { id: 'h3', run: setBlock('h3'), mark: 'H3' },
  { id: 'text', run: setBlock('text'), mark: <Pilcrow /> },
  { id: 'bullets', run: setBlock('bullets'), mark: <List /> },
  { id: 'numbers', run: setBlock('numbers'), mark: <ListOrdered /> },
] as const;

/** What styles the picked words or lines. A press leaves the caret where it is in the text. */
export function MarkdownToolbar({
  view,
  disabled,
}: {
  view: EditorView | null;
  disabled: boolean;
}) {
  const { t } = useTranslation();
  return (
    <FileEditorToolbar aria-label={t('bots.chat.file.style.label')}>
      {STYLES.map(({ id, run, mark }) => (
        <IconButton
          key={id}
          variant="quiet"
          className="text-operate font-semibold max-md:size-(--control-h-lg)"
          aria-label={t(`bots.chat.file.style.${id}`)}
          title={t(`bots.chat.file.style.${id}`)}
          disabled={disabled || !view}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            if (!view) return;
            run(view);
            view.focus();
          }}
        >
          {mark}
        </IconButton>
      ))}
    </FileEditorToolbar>
  );
}
