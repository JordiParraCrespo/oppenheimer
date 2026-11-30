import { PenLine } from '@oppenheimer/design-system-web/icons';
import { FIELD_BOUNDS } from '@oppenheimer/shared';
import { useController } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useNewSessionDraft } from '../hooks/use-new-session-form';

/**
 * The name field beside the project, over New session's box. Left empty, the
 * session is named from its conversation and renamed as it goes on; a name
 * typed here is the person's, sent with the create and never replaced.
 *
 * It binds its own field, so a keystroke re-renders this field and nothing
 * else (`new-session-form-render.spec.tsx`). It is drawn as the project chip
 * beside it is (`ChipSelect`'s `tab` trigger): borderless and muted, the hover
 * wash on hover and while it has focus, with the focus ring the outline would
 * have drawn.
 */
export function NewSessionName() {
  const { t } = useTranslation();
  const { control } = useNewSessionDraft();
  // The field takes no ref: nothing focuses it from outside, and reading the
  // controller's ref in render would leave this component uncompiled.
  const {
    field: { value, onChange, onBlur },
  } = useController({ control, name: 'name' });

  return (
    <label className="inline-flex h-(--control-h-sm) min-w-0 items-center gap-1.5 rounded-sm px-2.5 text-[13px] text-fg-muted transition-colors duration-fast ease-standard hover:bg-hover-surface hover:text-fg focus-within:bg-hover-surface focus-within:text-fg focus-within:outline-2 focus-within:outline-primary focus-within:outline-offset-2">
      <PenLine className="size-3.5 shrink-0" aria-hidden />
      <input
        name="name"
        value={value}
        onChange={onChange}
        onBlur={onBlur}
        maxLength={FIELD_BOUNDS.displayName.max}
        autoComplete="off"
        aria-label={t('sessions.new.name.label')}
        placeholder={t('sessions.new.name.placeholder')}
        className="w-[28ch] min-w-0 truncate bg-transparent text-fg outline-none placeholder:text-fg-muted"
      />
    </label>
  );
}
