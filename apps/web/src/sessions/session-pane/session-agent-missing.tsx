import { windowAgent } from '@oppenheimer/frontend-consumer';
import {
  useHostPresence,
  useOpenSessionWindow,
  useSessionAgentMissing,
} from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import { CODING_AGENTS, type CodingAgentId } from '@oppenheimer/shared/agents';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { requestTerminal } from '../lib/terminal-requests';
import { AgentMissingPane } from './agent-missing-pane';

/**
 * Over the agent's terminal while its agent is not installed on the host:
 * the runner's window there says the same in plain text and waits, and this
 * says it the way the console does, with Install. Install runs the runner's
 * install command in a new terminal of the session's side pane, where the
 * person sees it run and answers anything it asks: a terminal already open
 * may be running something else (an editor, ssh), which would take the
 * command as its own input. Open terminal shows one already open. Nothing is drawn while the agent is there,
 * or while the host has not answered: the terminal under it says what the
 * host's window says.
 *
 * `onShowSide` opens the side pane; absent, there is none here, and the pane
 * offers the command to copy instead.
 */
export function SessionAgentMissing({
  sessionId,
  hostId,
  agent,
  onShowSide,
}: {
  sessionId: string;
  hostId: string;
  agent: CodingAgentId;
  onShowSide?: () => void;
}) {
  const { t } = useTranslation();
  const { data: missing } = useSessionAgentMissing(sessionId);
  const { data: host } = useHostPresence({
    watching: false,
    select: (hosts) => hosts.find((entry) => entry.id === hostId)?.name,
  });
  const openWindow = useOpenSessionWindow();
  const [installing, setInstalling] = useState(false);
  if (!missing) return null;

  // The shell to show: the runner opens one beside the agent, and the person
  // may have opened more. A second agent's window is no shell.
  const shell = missing.windows.find(
    (window) => window.index !== 0 && !window.agentMissing && windowAgent(window.name) === null,
  );
  const inTerminal = (command?: string) => {
    if (!onShowSide) return;
    const show = (window: number) => {
      requestTerminal(sessionId, window, command);
      onShowSide();
      if (command) setInstalling(true);
    };
    if (shell && !command) {
      show(shell.index);
      return;
    }
    openWindow.mutate({ sessionId }, { onSuccess: (opened) => show(opened.window.index) });
  };

  return (
    <div className="absolute inset-0 flex flex-col overflow-y-auto bg-term-bg px-6 py-10">
      <AgentMissingPane
        agent={agent}
        label={CODING_AGENTS[agent].label}
        host={host ?? t('sessions.session.hostLink.thisHost')}
        install={missing.install}
        installing={installing}
        opening={openWindow.isPending}
        {...(onShowSide
          ? { onInstall: () => inTerminal(missing.install), onOpenTerminal: () => inTerminal() }
          : {})}
        failure={
          <ErrorAlert
            error={openWindow.error}
            fallback={t('sessions.agentMissing.openFailed')}
            onDismiss={() => openWindow.reset()}
          />
        }
      />
    </div>
  );
}
