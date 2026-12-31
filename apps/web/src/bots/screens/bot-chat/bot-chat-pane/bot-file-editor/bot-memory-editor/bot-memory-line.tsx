import { FileEditorLine } from '@oppenheimer/design-system-web';
import type { ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import type { useMemoryLines } from './hooks/use-memory-lines';

/**
 * One fact as a line that is typed in. Of its own, with each prop named, so
 * that the field is drawn again only when one of them is another.
 */
export function BotMemoryLine({
  id,
  on,
  tabStop,
  value,
  note,
  readOnly,
  placeholder,
  'aria-invalid': invalid,
}: Pick<
  ComponentProps<typeof FileEditorLine>,
  'value' | 'note' | 'readOnly' | 'placeholder' | 'aria-invalid'
> & {
  id: string;
  on: ReturnType<typeof useMemoryLines>['on'];
  /** Tab comes to one line of the document, the one the caret was in; the arrows go to the others. */
  tabStop: boolean;
}) {
  const { t } = useTranslation();
  return (
    <FileEditorLine
      aria-label={t('bots.settings.memory.fact')}
      tabIndex={tabStop ? 0 : -1}
      ref={(field) => (field ? on.mount(id, field) : undefined)}
      onFocus={() => on.focus(id)}
      onBlur={(event) => on.blur(id, event)}
      onChange={(event) => on.change(id, event.target.value)}
      onKeyDown={(event) => on.press(id, event)}
      onPaste={(event) => on.paste(id, event)}
      value={value}
      note={note}
      readOnly={readOnly}
      placeholder={placeholder}
      aria-invalid={invalid}
    />
  );
}
