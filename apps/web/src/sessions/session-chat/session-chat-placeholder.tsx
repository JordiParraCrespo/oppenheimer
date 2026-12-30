import { AgentMark, ClaudeCodeMascot, EmptyState } from '@oppenheimer/design-system-web';
import type { SessionAgent } from '@oppenheimer/frontend-consumer';
import type { ReactNode } from 'react';

/** The column with no turn to draw: whose chat it is, and why nothing is there. */
export function SessionChatPlaceholder({
  agent,
  title,
  children,
}: {
  agent: SessionAgent | null;
  title: string;
  children: ReactNode;
}) {
  return (
    <EmptyState className="flex-1">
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
        <EmptyState.Title>{title}</EmptyState.Title>
        <EmptyState.Description>{children}</EmptyState.Description>
      </EmptyState.Header>
    </EmptyState>
  );
}
