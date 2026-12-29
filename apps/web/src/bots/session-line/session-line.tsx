import { TraceGroup } from '@oppenheimer/design-system-web';
import { MessagesSquare } from '@oppenheimer/design-system-web/icons';
import { useTranslation } from 'react-i18next';
import { SessionLineLink } from './session-line-link';

/**
 * The sessions a piece of a bot's answer is about, on a quiet line over it:
 * the one session by its name and what it is doing now, several as "3
 * sessions" that opens to each. A short curve joins the line to the words
 * under it.
 */
export function SessionLine({
  sessions,
}: {
  /** `name` stands in until the session is read; none reads "Open session". */
  sessions: readonly { sessionId: string; name?: string }[];
}) {
  const { t } = useTranslation();
  const [only] = sessions;
  if (!only) return null;
  const links = sessions.map(({ sessionId, name }) => (
    <SessionLineLink key={sessionId} sessionId={sessionId} name={name} />
  ));
  return (
    <div data-slot="session-line" className="-mb-2 flex min-w-0 items-start gap-3">
      <span
        aria-hidden
        className="mt-3.5 h-3 w-3 shrink-0 rounded-tl-lg border-border-strong border-t border-l"
      />
      <div className="flex min-w-0 flex-1 flex-col">
        {sessions.length === 1 ? (
          links
        ) : (
          <TraceGroup
            icon={<MessagesSquare />}
            summary={t('bots.chat.sessionLine', { count: sessions.length })}
          >
            {links}
          </TraceGroup>
        )}
      </div>
    </div>
  );
}
