import { FileEditorToolbar, IconButton } from '@oppenheimer/design-system-web';
import { Bold, Italic, List, ListOrdered, Pilcrow } from '@oppenheimer/design-system-web/icons';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { shortcutLabel } from '../../../../lib/shortcut-label';
import { TEXT_STYLES, type TextStyle } from './lib/text-styles';

const MARKS: Record<TextStyle, ReactNode> = {
  bold: <Bold />,
  italic: <Italic />,
  h1: 'H1',
  h2: 'H2',
  h3: 'H3',
  text: <Pilcrow />,
  bullets: <List />,
  numbers: <ListOrdered />,
};
const KEYS: Partial<Record<TextStyle, string>> = { bold: 'B', italic: 'I' };

/** What styles the picked words or lines. A press leaves the caret where it is in the text. */
export function MarkdownToolbar({
  disabled = false,
  onStyle,
}: {
  disabled?: boolean;
  onStyle?: (style: TextStyle) => void;
}) {
  const { t } = useTranslation();
  return (
    <FileEditorToolbar aria-label={t('bots.chat.file.style.label')}>
      {TEXT_STYLES.map((style) => {
        const name = t(`bots.chat.file.style.${style}`);
        const key = KEYS[style];
        return (
          <IconButton
            key={style}
            variant="quiet"
            className="text-operate font-semibold max-md:size-(--control-h-lg)"
            aria-label={name}
            title={key ? `${name} (${shortcutLabel(key)})` : name}
            disabled={disabled}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onStyle?.(style)}
          >
            {MARKS[style]}
          </IconButton>
        );
      })}
    </FileEditorToolbar>
  );
}
