import { cn } from '@oppenheimer/design-system-web';
import { PenLine } from '@oppenheimer/design-system-web/icons';
import { useStoredText } from '@oppenheimer/frontend-web';
import { FIELD_BOUNDS } from '@oppenheimer/shared';
import { useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useNewSessionDraft } from '../hooks/use-new-session-form';
import { NEW_SESSION_NAME, newSessionTexts, setNewSessionName } from '../lib/new-session-task';

/**
 * The name field beside the project, over New session's box. A session started
 * here needs one: send with it blank asks for it (`NewSessionSend`), and the
 * field reads in the danger ink until something is typed. The name is the
 * person's, sent with the create and never replaced.
 *
 * It is kept where the task is (`new-session-task.ts`), not on the draft: a
 * name belongs to the session being written, so it outlives leaving the screen
 * and a reload as the task does, is forgotten with it once the session starts,
 * and is never offered to the next one as the chips' choices are.
 *
 * It reads its own text, so a keystroke re-renders this field and nothing else
 * (`new-session-form-render.spec.tsx`). While empty it sits beside the project
 * chip in muted text with no hover box or focus outline (deliberately omitted
 * here); once a name is typed it takes the project chip's translucent tint and
 * bright ink (`bg-hover-surface text-fg`) and hugs its content width.
 */
export function NewSessionName() {
  const { t } = useTranslation();
  const name = useStoredText(newSessionTexts, NEW_SESSION_NAME);
  const named = name.trim().length > 0;
  const { control, getValues, setValue } = useNewSessionDraft();
  const missing = useWatch({
    control,
    name: 'missing',
    compute: (fields) => fields.includes('name'),
  });

  function rename(next: string) {
    setNewSessionName(next);
    const left = getValues('missing');
    if (!next.trim() || !left.includes('name')) return;
    setValue(
      'missing',
      left.filter((field) => field !== 'name'),
    );
  }

  return (
    <label
      className={cn(
        'inline-flex h-(--control-h-sm) min-w-0 items-center gap-1.5 rounded-sm px-2.5 text-[13px] text-fg-muted transition-colors duration-fast ease-standard hover:text-fg focus-within:text-fg',
        named && 'bg-hover-surface text-fg',
        missing && 'text-danger',
      )}
    >
      <PenLine className="size-3.5 shrink-0" aria-hidden />
      <input
        name="name"
        value={name}
        onChange={(event) => rename(event.target.value)}
        size={16}
        maxLength={FIELD_BOUNDS.displayName.max}
        autoComplete="off"
        required
        aria-invalid={missing}
        aria-label={t('sessions.new.name.label')}
        placeholder={t('sessions.new.name.placeholder')}
        className={cn(
          'field-sizing-content min-w-0 max-w-full truncate bg-transparent text-fg outline-none placeholder:text-fg-muted',
          missing && 'placeholder:text-danger',
        )}
      />
    </label>
  );
}
