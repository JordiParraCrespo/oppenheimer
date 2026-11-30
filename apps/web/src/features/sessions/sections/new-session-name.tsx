import { PenLine } from '@oppenheimer/design-system-web/icons';
import { useStoredText } from '@oppenheimer/frontend-web';
import { FIELD_BOUNDS } from '@oppenheimer/shared';
import { useTranslation } from 'react-i18next';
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
 * (`new-session-form-render.spec.tsx`). It is drawn as the project chip beside
 * it is (`ChipSelect`'s `tab` trigger): borderless and muted, the hover wash on
 * hover and while it has focus, with the focus ring the outline would have drawn.
 */
export function NewSessionName() {
  const { t } = useTranslation();
  const name = useStoredText(newSessionTexts, NEW_SESSION_NAME);

  return (
    <label className="inline-flex h-(--control-h-sm) min-w-0 items-center gap-1.5 rounded-sm px-2.5 text-[13px] text-fg-muted transition-colors duration-fast ease-standard hover:bg-hover-surface hover:text-fg focus-within:bg-hover-surface focus-within:text-fg focus-within:outline-2 focus-within:outline-primary focus-within:outline-offset-2">
      <PenLine className="size-3.5 shrink-0" aria-hidden />
      <input
        name="name"
        value={name}
        onChange={(event) => setNewSessionName(event.target.value)}
        maxLength={FIELD_BOUNDS.displayName.max}
        autoComplete="off"
        aria-label={t('sessions.new.name.label')}
        placeholder={t('sessions.new.name.placeholder')}
        className="w-[28ch] min-w-0 truncate bg-transparent text-fg outline-none placeholder:text-fg-muted"
      />
    </label>
  );
}
