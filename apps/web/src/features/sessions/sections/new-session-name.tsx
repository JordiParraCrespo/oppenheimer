import { cn } from '@oppenheimer/design-system-web';
import { PenLine } from '@oppenheimer/design-system-web/icons';
import { useStoredText } from '@oppenheimer/frontend-web';
import { FIELD_BOUNDS } from '@oppenheimer/shared';
import { useTranslation } from 'react-i18next';
import { useKeyboardFocus } from '../hooks/use-keyboard-focus';
import { NEW_SESSION_NAME, newSessionTexts, setNewSessionName } from '../lib/new-session-task';

/**
 * The name field beside the project, over New session's box. Left empty, the
 * session is named from its conversation and renamed as it goes on; a name
 * typed here is the person's, sent with the create and never replaced.
 *
 * It is kept where the task is (`new-session-task.ts`), not on the draft: a
 * name belongs to the session being written, so it outlives leaving the screen
 * and a reload as the task does, is forgotten with it once the session starts,
 * and is never offered to the next one as the chips' choices are.
 *
 * It reads its own text, so a keystroke re-renders this field and nothing else
 * (`new-session-form-render.spec.tsx`). While empty it sits beside the project
 * chip in muted text with no hover or focus box; once a name is typed it takes
 * the project chip's translucent tint and bright ink (`bg-hover-surface text-fg`)
 * and hugs its content width, showing a focus outline only on keyboard focus
 * (`useKeyboardFocus`).
 */
export function NewSessionName() {
  const { t } = useTranslation();
  const name = useStoredText(newSessionTexts, NEW_SESSION_NAME);
  const focus = useKeyboardFocus();
  const named = name.trim().length > 0;

  return (
    <label
      onPointerDown={focus.onPointerDown}
      className={cn(
        'inline-flex h-(--control-h-sm) min-w-0 items-center gap-1.5 rounded-sm px-2.5 text-[13px] text-fg-muted outline-primary transition-colors duration-fast ease-standard hover:text-fg focus-within:text-fg',
        named && 'bg-hover-surface text-fg',
        focus.focused && 'outline-2',
      )}
    >
      <PenLine className="size-3.5 shrink-0" aria-hidden />
      <input
        name="name"
        value={name}
        onChange={(event) => setNewSessionName(event.target.value)}
        onFocus={focus.onFocus}
        onBlur={focus.onBlur}
        size={16}
        maxLength={FIELD_BOUNDS.displayName.max}
        autoComplete="off"
        aria-label={t('sessions.new.name.label')}
        placeholder={t('sessions.new.name.placeholder')}
        className="field-sizing-content min-w-0 max-w-full truncate bg-transparent text-fg outline-none placeholder:text-fg-muted"
      />
    </label>
  );
}
