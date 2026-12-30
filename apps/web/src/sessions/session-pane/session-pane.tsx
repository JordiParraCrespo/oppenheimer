import type { SessionEntity } from '@oppenheimer/frontend-consumer';
import { useSuspenseSession } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert, PageBar } from '@oppenheimer/frontend-web';
import { isCodingAgentId } from '@oppenheimer/shared/agents';
import { Link } from '@tanstack/react-router';
import { lazy, type ReactNode, Suspense, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChatViewIcons } from '../components/chat-view-icons';
import { ChatViewToggle } from '../components/chat-view-toggle';
import { useChatAvailable, useChatReading, useSessionChat } from '../hooks/use-session-chat';
import { useClearUnreadOnOpen } from '../hooks/use-session-unread';
import {
  type ChatStart,
  DEFAULT_SESSION_VIEW,
  type PaneReading,
  type SessionView,
} from '../lib/chat-view';
import { createFileHandOff } from '../lib/file-hand-off';
import { createUnsentFiles } from '../lib/unsent-files';
import { SessionChat } from '../session-chat/session-chat';
import { CloudSessionAway } from './cloud-session-away';
import { usePreviewPane } from './hooks/use-preview-pane';
import { usePreviewsOffered } from './hooks/use-previews-offered';
import { useReadOnOpen } from './hooks/use-read-on-open';
import { useRestartOnOpen } from './hooks/use-restart-on-open';
import { useSessionAttention } from './hooks/use-session-attention';
import { useSessionStart } from './hooks/use-session-start';
import { PreviewFrame } from './preview-frame';
import { PreviewToggle } from './preview-toggle';
import { SessionAgentMissing } from './session-agent-missing';
import { SessionBar } from './session-bar';
import { SessionCloud } from './session-cloud';
import { SessionCloudChat } from './session-cloud-chat/session-cloud-chat';
import { SessionProvisioning } from './session-provisioning/session-provisioning';
import { SessionShareButton } from './session-share-button';
import { SessionStartLine } from './session-start-line';
import { SessionStopped, type StoppedSession } from './session-stopped';
import { StartLogAlert } from './start-log-alert';
import { TerminalSkeleton } from './terminal-skeleton';

/**
 * The side pane loads when first opened: the session pane is the console's
 * first load, and most readers never open the pane.
 */
const SessionSidePane = lazy(() =>
  import('./session-side-pane/session-side-pane').then((module) => ({
    default: module.SessionSidePane,
  })),
);

/**
 * One session once it has answered, in `SessionScreen`'s `QueryState.Data`:
 * a terminal and its chat, from the start on when the agent has one; the steps
 * of a start with none, or of one that failed; the ghost of a stopped one on
 * its way back; or a finished session. Each is somebody's bookmark, so each answers on its own rather than a terminal
 * opening over a session with no PTY. The session is read here, under
 * Suspense, and shared by every branch. A refetch that fails is said beside
 * a pane that is not the terminal; the terminal streams on its own link and
 * says what that link is doing itself.
 *
 * With `bar`, the route draws no bar of its own (`staticData.bar: 'own'`) and
 * this pane draws the session's (`SessionBar`) over every branch, with the
 * view switch and Share in it. Without one (a pull request's review session,
 * under the pull request's toolbar), those two close the terminal's status
 * line instead.
 */
export function SessionPane({
  sessionId,
  restartOnOpen = false,
  readOnOpen = true,
  closed,
  bar,
  terminal,
  side,
}: {
  sessionId: string;
  /**
   * Restart a session that is stopped when the pane opens. The caller
   * decides: the session's own page does, the side pane (which a stored
   * layout reopens beside another session) and a run's own stopped pane do
   * not.
   */
  restartOnOpen?: boolean;
  /**
   * Whether drawing the pane reads the session's finished turn (its blue
   * dot goes). On by default; off where that unread turn is what the pane is
   * shown for (an Inbox card), so opening it does not take the card away.
   */
  readOnOpen?: boolean;
  /**
   * The session's terminal, also while a session read as a chat is starting
   * or a stopped one is coming back, when it attaches to nothing (`reading.beforeUp`): the screen composes it,
   * with whatever its status bar carries. `reading` is the session's chat and how
   * the pane reads it, held here because the chat is a view of its own, beside the terminal rather than inside it:
   * the terminal feeds it and draws it over its grid as `cover`. `status` is
   * what the terminal's status line carries beside the link: the view switch
   * and Share when there is no bar to hold them, else nothing.
   */
  terminal: (session: SessionEntity, reading: PaneReading, status: ReactNode) => ReactNode;
  /**
   * Present: the pane draws the session's bar, with the open tabs (`open`)
   * for its title under Sessions.
   */
  bar?: { open?: ReactNode };
  /**
   * What the side pane draws for another session and for a bot's chat, from
   * the screen: the first is this pane, which cannot import itself, the second
   * the bots module's. Absent, there is no side pane (a session opened in
   * another's side pane has none of its own).
   */
  side?: { session: (sessionId: string) => ReactNode; bot?: (botId: string) => ReactNode };
  /**
   * What to draw instead of the session's own stopped pane.
   *
   * A run opened from the automations list is the same terminal and a
   * different thing to say about it: a run's turn ended and its session did
   * not, and the way back in is **Open session**, not Restart, with no
   * New session under it. The route composes the two — the terminal is this
   * module's, the run's vocabulary is the automations module's, and
   * neither imports the other.
   */
  closed?: (session: StoppedSession) => ReactNode;
}) {
  const { t } = useTranslation();
  const [view, setView] = useState<SessionView>(DEFAULT_SESSION_VIEW);
  const previewsOn = usePreviewsOffered();
  // The side pane beside the terminal: its toggle is in the bar, the pane in
  // the row under it, so the one state both read lives here.
  const preview = usePreviewPane();
  const chat = useSessionChat(sessionId, sessionId);
  // Made once: the terminal delivers the files it catches over the chat, the
  // chat's composer takes them.
  const [files] = useState(createFileHandOff);
  const [unsent] = useState(createUnsentFiles);
  const { data: session, error } = useSuspenseSession(sessionId);
  // Opening a session reads what its last turn left: its blue dot goes.
  useReadOnOpen(session, readOnOpen);
  // Nor the reader's own Mark as unread, where the turn is kept unread.
  useClearUnreadOnOpen(sessionId, readOnOpen);
  // The reader's time on it, open and attended, for Analytics.
  useSessionAttention(sessionId, readOnOpen);
  // The way back from a stopped session. Held here because this screen is the
  // one that branches on the lifecycle; the pane below it takes props only.
  const comeback = useRestartOnOpen(session, restartOnOpen);
  const restarting = comeback.status.kind === 'restarting';
  const { opening, progress, read, isNew, coming, onChatLate, onNoChat } = useSessionStart(
    session,
    { available: useChatAvailable(chat), restarting },
  );
  // Drawn while the chat is on its way, before the log answers too, and kept
  // once the agent runs, until its first turn stands in its place.
  const start: ChatStart | null =
    isNew && (coming || progress)
      ? {
          task: progress?.task ?? null,
          since: progress?.retriedAt ?? session.createdAt,
          line: <SessionStartLine session={session} progress={progress} />,
          note: progress?.downloading ? t('sessions.provisioning.downloading') : null,
        }
      : null;
  const sideOffered = Boolean(bar && side);
  const reading: PaneReading = {
    chat,
    coming,
    beforeUp: beforeUpOf({ session, opening, restarting }),
    whileBlank: comeback.asked ? <TerminalSkeleton /> : null,
    onChatLate,
    onNoChat,
    view,
    onViewChange: setView,
    cover: (
      <SessionChat
        chat={chat}
        agent={session.agent}
        readOnly={false}
        attach={{ sessionId, files, unsent }}
        coming={coming}
        isDown={restarting}
        start={start}
        waitingSince={session.state === 'waiting-on-you' ? session.observedSince : null}
        onOpenTerminal={() => setView('terminal')}
      />
    ),
    files,
  };
  // Whether there is a chat, or one is coming, so the view switch is offered.
  const { offered: chatOffered } = useChatReading(reading);
  // A start is read where the session will be: in its chat, or in the
  // terminal's place on Terminal, with the switch between them throughout. So
  // is a session on its way back, from the press to its conversation: the
  // stopped pane goes at once, and one placeholder stands until then.
  const startsInPlace = opening && chatOffered;
  // The chat draws the start, so it is the one to say that its log cannot be read.
  const startIsRead = view === 'chat' && (startsInPlace || (coming && start !== null));
  const switchOffered = chatOffered && (session.isLive || opening || restarting);

  // The view switch and Share have one home, decided here once: the session's
  // bar when the route lets this pane draw one, else the terminal's status
  // line. Nothing below chooses again; each place takes what it is handed.
  const { head, statusItems } = bar
    ? {
        head: (
          <SessionBar
            session={session}
            open={bar.open}
            tabs={switchOffered ? <ChatViewIcons view={view} onViewChange={setView} /> : null}
            preview={
              session.isLive && sideOffered ? (
                <PreviewToggle open={preview.open} onToggle={() => preview.toggle(!preview.open)} />
              ) : null
            }
          />
        ),
        statusItems: null,
      }
    : {
        head: null,
        statusItems: (
          <>
            {switchOffered ? <ChatViewToggle view={view} onViewChange={setView} /> : null}
            <SessionShareButton sessionId={session.id} place="status" />
          </>
        ),
      };
  const alert = (
    <>
      {head}
      <ErrorAlert error={error} fallback={t('sessions.screen.loadFailed')} />
    </>
  );

  // A cloud session launched at its vendor has no host and no terminal of
  // ours to attach to or start: it is followed at the vendor. Its bar is its
  // name alone, with none of a host session's Share.
  if (session.cloud) {
    return (
      <>
        {bar ? (
          <PageBar title={bar.open ?? session.name} tone={bar.open ? 'chrome' : 'page'} />
        ) : null}
        <ErrorAlert error={error} fallback={t('sessions.screen.loadFailed')} />
        <CloudSessionAway session={session} />
      </>
    );
  }

  // The **lifecycle** decides which pane this is, never the derived group: the
  // group is organised by what needs you, so an `idle` session has a live PTY
  // and a `waiting-on-you` one may be a terminal or a failure. What the pane
  // turns on is whether a terminal exists to attach to, or is on its way:
  // under a chat, or back from a stop.
  // A cloud session the host has started is at its vendor from then on
  // (claude.ai/code, chatgpt.com/codex): no terminal to attach to, so it never
  // reaches the panes below.
  if (
    session.isCloud &&
    session.cloudSessionId &&
    session.lifecycle !== 'failed' &&
    !session.isResolved
  ) {
    return (
      <>
        {alert}
        {session.agent === 'claude-code' ? (
          <SessionCloudChat session={session} />
        ) : (
          <SessionCloud session={session} />
        )}
      </>
    );
  }

  if ((opening && !startsInPlace) || session.lifecycle === 'failed') {
    return (
      <>
        {alert}
        <SessionProvisioning session={session} />
      </>
    );
  }

  if (!session.isLive && !startsInPlace && !restarting) {
    return (
      <>
        {alert}
        <SessionStopped
          session={session}
          comeback={comeback}
          newSession={<Link to="/sessions/new" />}
          closed={closed}
        />
      </>
    );
  }

  return (
    /* The terminal runs from the bar to the pane's foot with no frame or
       canvas around it, so it reads as the pane itself. Its grid stands
       in the session's 760px `TerminalColumn` so mono output keeps a readable
       measure on a wide display; the ground either side is the terminal's
       colour, so column and pane read as one surface. Read as a chat it is
       the same colour: the chat's ground is the terminal's (`--chat-ground`),
       so switching views changes what is drawn and never the pane's colour or
       the bar's, and the chat scrolls the whole pane at the grid's measure. */
    <>
      {head}
      {/* No terminal to say it yet: a read of the session that fails. */}
      {startsInPlace || restarting ? (
        <ErrorAlert error={error} fallback={t('sessions.screen.loadFailed')} />
      ) : null}
      {startIsRead ? <StartLogAlert read={read} /> : null}
      {/* The terminal's column, and beside it the side pane when it is open
          (`SessionsConsole.dc.html`): a row, so the terminal keeps the width
          the pane leaves it. */}
      <div className="flex min-h-0 flex-1">
        <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-term-bg">
          {terminal(session, reading, statusItems)}
          {/* The agent's terminal says, in plain text, that its agent is not
              on the host and waits for it; this says it over the terminal,
              with Install, until the agent starts. */}
          {session.isLive &&
          !opening &&
          session.hostId &&
          isCodingAgentId(session.agent) &&
          session.agent !== 'shell' ? (
            <SessionAgentMissing
              sessionId={session.id}
              hostId={session.hostId}
              agent={session.agent}
              {...(sideOffered ? { onShowSide: () => preview.toggle(true) } : {})}
            />
          ) : null}
        </div>
        {sideOffered && side ? (
          <PreviewFrame phase={preview.phase} onTransitionEnd={preview.onTransitionEnd}>
            <Suspense fallback={null}>
              <SessionSidePane
                sessionId={session.id}
                sessionEngine={{ agent: session.agent, ...session.launch }}
                // Its windows are asked for once there is a session to have them.
                hostId={restarting ? null : session.hostId}
                previews={previewsOn(session.hostId)}
                onClose={() => preview.toggle(false)}
                session={side.session}
                bot={side.bot}
              />
            </Suspense>
          </PreviewFrame>
        ) : null}
      </div>
    </>
  );
}

/** What stands in the terminal's place while there is none to attach to; null once there is. */
function beforeUpOf({
  session,
  opening,
  restarting,
}: {
  session: SessionEntity;
  opening: boolean;
  restarting: boolean;
}): ReactNode {
  if (opening) return <SessionProvisioning session={session} />;
  return restarting ? <TerminalSkeleton /> : null;
}
