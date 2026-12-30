import { ApprovalPanel } from '@oppenheimer/design-system-web';
import type { SessionAgent } from '@oppenheimer/frontend-consumer';
import { sessionAgentLabel } from '@oppenheimer/frontend-consumer';
import { useTranslation } from 'react-i18next';

/**
 * The agent waits on an answer the chat cannot show (`useTerminalWait`): says
 * so where the composer was, with the way to its terminal. The composer is
 * away because its words, and the Enter after them, would land in the dialog
 * and could pick an option nobody read. `onDismiss` brings it back, for a
 * reader who sees that nothing waits.
 */
export function ChatTerminalWaitCard({
  agent,
  onOpenTerminal,
  onDismiss,
}: {
  agent: SessionAgent;
  onOpenTerminal: () => void;
  onDismiss: () => void;
}) {
  const { t } = useTranslation();
  return (
    <ApprovalPanel
      className="motion-safe:animate-appear"
      title={t('sessions.chat.terminalWait.title', { agent: sessionAgentLabel(agent) })}
      detail={
        <p className="m-0 text-[13.5px] text-fg-muted leading-normal">
          {t('sessions.chat.terminalWait.description')}
        </p>
      }
      choices={[
        { label: t('sessions.chat.terminalWait.open') },
        { label: t('sessions.chat.terminalWait.dismiss') },
      ]}
      onChoose={(index) => (index === 0 ? onOpenTerminal() : onDismiss())}
      onDismiss={onDismiss}
    />
  );
}
