import {
  ActivityPanelMore,
  ActivityPanelRow,
  ActivityPanelSection,
} from '@oppenheimer/design-system-web';
import {
  agentNoteFor,
  lastMovedAt,
  type SessionEntity,
  sessionDotOf,
  stateWordFor,
} from '@oppenheimer/frontend-consumer';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SessionGlyph } from '../../../../components/session-glyph';

/** The rows drawn before Show more, so the panel's other sections stay in sight. */
const SHOWN = 5;

/**
 * The sessions the bot started that are still open, the ones that need you
 * first: each with its state, what its agent says it is doing and when it
 * last moved, opening beside the chat. Props only.
 */
export function BotPanelSessions({
  sessions,
  when,
  onOpen,
}: {
  sessions: readonly SessionEntity[];
  when: (date: Date) => string;
  onOpen: (sessionId: string) => void;
}) {
  const { t } = useTranslation();
  const [all, setAll] = useState(false);
  const rows = all ? sessions : sessions.slice(0, SHOWN);
  const rest = sessions.length - rows.length;

  return (
    <ActivityPanelSection label={t('bots.chat.panel.sessionCount', { count: sessions.length })}>
      {rows.map((session) => {
        const state = t(`sessions.session.state.${stateWordFor(session)}`);
        const message = agentNoteFor(session)?.message;
        return (
          <ActivityPanelRow
            key={session.id}
            icon={<SessionGlyph tone={sessionDotOf(session)} />}
            note={message ? `${state} · ${message}` : state}
            detail={when(lastMovedAt(session))}
            onClick={() => onOpen(session.id)}
          >
            <span title={session.name}>{session.name}</span>
          </ActivityPanelRow>
        );
      })}
      {rest > 0 ? (
        <ActivityPanelMore onClick={() => setAll(true)}>
          {t('bots.chat.panel.sessionsMore', { count: rest })}
        </ActivityPanelMore>
      ) : null}
    </ActivityPanelSection>
  );
}
