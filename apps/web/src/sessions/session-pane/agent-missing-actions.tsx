import { Button } from '@oppenheimer/design-system-web';
import { Download, SquareTerminal } from '@oppenheimer/design-system-web/icons';
import { useTranslation } from 'react-i18next';

/**
 * What a reader can press while the agent is missing: Install, with the host's
 * terminal beside it, or the terminal alone where the runner installs nothing.
 * Neither where there is no side pane to open one in.
 */
export function AgentMissingActions({
  label,
  installing,
  onInstall,
  onOpenTerminal,
  opening,
}: {
  label: string;
  installing: boolean;
  onInstall?: () => void;
  onOpenTerminal?: () => void;
  opening: boolean;
}) {
  const { t } = useTranslation();
  if (onInstall) {
    return (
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
    );
  }
  if (!onOpenTerminal) return null;
  return (
    <Button
      onClick={onOpenTerminal}
      pending={opening}
      pendingLabel={t('sessions.side.terminal.opening')}
    >
      <SquareTerminal />
      {t('sessions.agentMissing.openTerminal')}
    </Button>
  );
}
