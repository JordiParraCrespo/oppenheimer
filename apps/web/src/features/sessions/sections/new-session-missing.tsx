import { FieldError } from '@oppenheimer/design-system-web';
import { useStoredText } from '@oppenheimer/frontend-web';
import { useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useDraftProject } from '../hooks/use-draft-project';
import { useNewSessionDraft } from '../hooks/use-new-session-form';
import { NEW_SESSION_NAME, newSessionTexts } from '../lib/new-session-task';

/**
 * What the last press of send found left out, said under the box until it is
 * filled. It is read off the fields as they are now, as each field's own mark
 * is, so nothing has to be cleared when one is filled. Its own section, so a
 * keystroke re-renders this line and not the composer.
 */
export function NewSessionMissing() {
  const { control } = useNewSessionDraft();
  const refused = useWatch({ control, name: 'refused' });
  return refused ? <MissingLine /> : null;
}

function MissingLine() {
  const { t } = useTranslation();
  const { control } = useNewSessionDraft();
  const project = useDraftProject(useWatch({ control, name: 'projectId' })).filed;
  const named = useStoredText(newSessionTexts, NEW_SESSION_NAME).trim() !== '';
  if (project && named) return null;
  const missing = project ? 'name' : named ? 'project' : 'both';
  return <FieldError className="mx-4.5">{t(`sessions.new.missing.${missing}`)}</FieldError>;
}
