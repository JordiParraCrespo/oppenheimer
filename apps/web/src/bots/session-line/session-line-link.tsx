import { sessionDotOf, stateWordFor } from '@oppenheimer/frontend-consumer';
import { useSession } from '@oppenheimer/frontend-consumer/react';
import { useTranslation } from 'react-i18next';
import { SessionGlyph } from '../components/session-glyph';
import { useSessionLink } from '../hooks/use-session-beside';

/**
 * One session on the line: its glyph, its name and its state, all one link.
 * A session that cannot be read keeps the name it was given and still opens:
 * its own pane says what went wrong.
 */
export function SessionLineLink({ sessionId, name }: { sessionId: string; name?: string }) {
  const { t } = useTranslation();
  const { data: session } = useSession(sessionId);
  const { link } = useSessionLink(sessionId);
  return (
    <a
      {...link}
      className="group/session -ml-2 inline-flex min-h-(--control-h-sm) max-w-full items-center gap-2 self-start rounded-sm px-2 text-fg-muted text-sm outline-none transition-colors duration-instant hover:text-fg focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-3.5 [&_svg]:shrink-0"
    >
      <SessionGlyph tone={session ? sessionDotOf(session) : 'idle'} />
      <span className="truncate underline-offset-3 group-hover/session:underline">
        {session?.name ?? name ?? t('bots.chat.openSession')}
      </span>
      {session ? (
        <span className="shrink-0 text-fg-subtle">
          {t(`sessions.session.state.${stateWordFor(session)}`)}
        </span>
      ) : null}
    </a>
  );
}
