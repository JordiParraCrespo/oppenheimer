import { FieldError } from '@oppenheimer/design-system-web';
import { useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useNewSessionDraft } from '../hooks/use-new-session-form';

/**
 * What the last press of send found left out, said under the box until it is
 * filled. Its own section, so filling a field re-renders this line and not the
 * composer.
 */
export function NewSessionMissing() {
  const { t } = useTranslation();
  const { control } = useNewSessionDraft();
  const missing = useWatch({ control, name: 'missing' });
  const [first] = missing;
  if (!first) return null;
  return (
    <FieldError className="mx-4.5">
      {t(`sessions.new.missing.${missing.length > 1 ? 'both' : first}`)}
    </FieldError>
  );
}
