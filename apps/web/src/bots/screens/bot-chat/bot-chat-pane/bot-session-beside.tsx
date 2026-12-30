import { IconButton, StatusDot, type StatusState } from '@oppenheimer/design-system-web';
import { ArrowLeft, ArrowUpRight, X } from '@oppenheimer/design-system-web/icons';
import { type SessionDotTone, sessionDotOf, stateWordFor } from '@oppenheimer/frontend-consumer';
import { useSession } from '@oppenheimer/frontend-consumer/react';
import { Link } from '@tanstack/react-router';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { focusOnMount } from '../../../lib/focus-on-mount';

/** The dot of each tone, as the session's own bar colours it. */
const DOTS = {
  pending: 'pending',
  waiting: 'failed',
  running: 'running',
  ready: 'running',
  failed: 'failed',
  idle: 'idle',
  done: 'completed',
} as const satisfies Record<SessionDotTone, StatusState>;

/**
 * One session beside the bot's chat, under a head with its name: back to the
 * activity panel when that is what it stands over, else a close, its state, its
 * own controls, and the way to its own page. `children` is the session itself,
 * the sessions module's: it draws Terminal / Chat into the head, in the
 * element it is handed (null until the head is on screen).
 */
export function BotSessionBeside({
  sessionId,
  overPanel,
  sidebarToggle,
  onClose,
  children,
}: {
  sessionId: string;
  /** The activity panel is on, so closing the session shows it again. */
  overPanel: boolean;
  sidebarToggle?: ReactNode;
  onClose: () => void;
  children: (controlsIn: HTMLElement | null) => ReactNode;
}) {
  const { t } = useTranslation();
  const { data: session } = useSession(sessionId);
  const [controlsIn, setControlsIn] = useState<HTMLElement | null>(null);
  const label = t('bots.chat.sessionBeside.label');
  const leave = t(overPanel ? 'bots.chat.sessionBeside.back' : 'bots.chat.sessionBeside.close');
  const full = t('bots.chat.sessionBeside.openFull');

  return (
    <section
      aria-label={session?.name ?? label}
      className="flex min-h-0 min-w-0 flex-1 flex-col border-border-subtle border-l"
    >
      <header className="flex h-12 shrink-0 items-center gap-2 border-border-subtle border-b px-3">
        {sidebarToggle}
        <IconButton
          size="sm"
          variant="quiet"
          aria-label={leave}
          title={leave}
          onClick={onClose}
          // The link that opened the session may be covered by it.
          ref={focusOnMount}
        >
          {overPanel ? <ArrowLeft /> : <X />}
        </IconButton>
        <h2 className="m-0 min-w-0 truncate font-medium text-body text-fg">
          {session?.name ?? label}
        </h2>
        {session ? (
          <StatusDot
            state={DOTS[sessionDotOf(session)]}
            density="compact"
            className="shrink-0 text-xs text-fg-muted"
          >
            {t(`sessions.session.state.${stateWordFor(session)}`)}
          </StatusDot>
        ) : null}
        <span className="flex-1" />
        <div ref={setControlsIn} className="flex shrink-0 items-center" />
        <IconButton
          size="sm"
          variant="quiet"
          aria-label={full}
          title={full}
          render={<Link to="/sessions/$sessionId" params={{ sessionId }} />}
        >
          <ArrowUpRight />
        </IconButton>
      </header>
      <div className="flex min-h-0 flex-1 flex-col">{children(controlsIn)}</div>
    </section>
  );
}
