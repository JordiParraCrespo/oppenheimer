import type { SessionEntity, SessionStartProgress } from '@oppenheimer/frontend-consumer';
import { useTranslation } from 'react-i18next';
import { useStartContext } from '../hooks/use-start-context';
import { startLine } from '../lib/provisioning-steps';

/**
 * What a session's start is doing now, in one line, for its chat to say where
 * the agent's "Working for" will stand: the step the host is on, then the
 * agent coming up until its first words.
 */
export function SessionStartLine({
  session,
  progress,
}: {
  session: SessionEntity;
  progress: SessionStartProgress | undefined;
}) {
  const { t } = useTranslation();
  const { context } = useStartContext(session);
  return startLine(progress, context, t);
}
