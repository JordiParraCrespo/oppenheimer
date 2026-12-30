import { AgentMark, ClaudeCodeMascot, EmptyState } from '@oppenheimer/design-system-web';
import type { SessionAgent } from '@oppenheimer/frontend-consumer';
import type { ReactNode } from 'react';

/**
 * The column with no turn to draw: whose chat it is, and why nothing is there.
 * While that is a wait (`waiting`) its title breathes and it is a status.
 */
export function SessionChatPlaceholder({
  agent,
  title,
  waiting = false,
  children,
}: {
  agent: SessionAgent | null;
  title: string;
  waiting?: boolean;
  children: ReactNode;
}) {
  return (
    <EmptyState className="flex-1" {...(waiting ? { role: 'status', 'aria-busy': true } : {})}>
      <EmptyState.Header>
        {agent ? (
          <EmptyState.Media>
            {agent === 'claude-code' ? (
              <ClaudeCodeMascot />
            ) : (
              <AgentMark agent={agent} className="size-10" />
            )}
          </EmptyState.Media>
        ) : null}
        <EmptyState.Title>
          {waiting ? <span className="motion-safe:animate-shimmer">{title}</span> : title}
        </EmptyState.Title>
        <EmptyState.Description>{children}</EmptyState.Description>
      </EmptyState.Header>
    </EmptyState>
  );
}
