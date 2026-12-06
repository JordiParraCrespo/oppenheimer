import { AgentMark, Button, CommandRow, EmptyState } from '@oppenheimer/design-system-web';
import { Download, LoaderCircle, SquareTerminal } from '@oppenheimer/design-system-web/icons';
import type { CodingAgentId } from '@oppenheimer/shared/agents';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

/**
 * The agent's pane while its agent is not installed on the host: what is
 * missing, the one action that installs it, and the command for a person who
 * would rather run it themselves. The session is already made, on its branch,
 * with its first task kept; the pane says so, and that it gives way to the
 * agent on its own, so nobody reads it as a failure to retry.
 *
 * `install` absent: the runner installs nothing for this agent, so the pane
 * points at the host's terminal and the agent's own docs. `onInstall` and
 * `onOpenTerminal` absent: there is no side pane to open a terminal in (a
 * pull request's review session), and the command is the way.
 */
export function AgentMissingPane({
  agent,
  label,
  host,
  install,
  installing,
  onInstall,
  onOpenTerminal,
  opening,
  failure,
}: {
  agent: CodingAgentId;
  /** The agent's name as the console writes it (`Claude Code`). */
  label: string;
  /** The host's name, or how the console says "this host" without one. */
  host: string;
  install?: string;
  /** Install was pressed: the command is running in a terminal beside this pane. */
  installing: boolean;
  onInstall?: () => void;
  onOpenTerminal?: () => void;
  /** A terminal to install in is being opened on the host. */
  opening: boolean;
  /** Why the terminal to install in did not open, drawn under the actions. */
  failure?: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <EmptyState className="my-auto">
      <EmptyState.Header>
        <EmptyState.Media variant="icon">
          <AgentMark agent={agent} />
        </EmptyState.Media>
        <EmptyState.Title>
          {t('sessions.agentMissing.title', { agent: label, host })}
        </EmptyState.Title>
        <EmptyState.Description>
          {t(
            install
              ? 'sessions.agentMissing.description'
              : 'sessions.agentMissing.descriptionManual',
            {
              agent: label,
            },
          )}
        </EmptyState.Description>
      </EmptyState.Header>
      <EmptyState.Content>
        {onInstall && install ? (
          <div className="flex flex-wrap justify-center gap-2">
            <Button
              onClick={onInstall}
              pending={opening}
              pendingLabel={t('sessions.side.terminal.opening')}
              disabled={installing}
            >
              <Download />
              {t('sessions.agentMissing.install', { agent: label })}
            </Button>
            {onOpenTerminal ? (
              <Button variant="secondary" onClick={onOpenTerminal} disabled={opening}>
                <SquareTerminal />
                {t('sessions.agentMissing.openTerminal')}
              </Button>
            ) : null}
          </div>
        ) : onOpenTerminal ? (
          <Button
            onClick={onOpenTerminal}
            pending={opening}
            pendingLabel={t('sessions.side.terminal.opening')}
          >
            <SquareTerminal />
            {t('sessions.agentMissing.openTerminal')}
          </Button>
        ) : null}
        {failure}
        {install ? (
          <CommandRow
            className="w-full max-w-110 text-left"
            command={install}
            lead={t('sessions.agentMissing.lead')}
            copyLabel={t('sessions.agentMissing.copy')}
            copiedLabel={t('sessions.agentMissing.copied')}
          />
        ) : null}
        <p className="flex items-center gap-2 text-fg-muted text-sm" aria-live="polite">
          <LoaderCircle aria-hidden className="size-3.5 shrink-0 motion-safe:animate-spin" />
          {t(installing ? 'sessions.agentMissing.installing' : 'sessions.agentMissing.waiting', {
            agent: label,
          })}
        </p>
      </EmptyState.Content>
    </EmptyState>
  );
}
