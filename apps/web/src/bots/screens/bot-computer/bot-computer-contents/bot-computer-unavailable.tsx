import { EmptyState } from '@oppenheimer/design-system-web';
import { HardDrive } from '@oppenheimer/design-system-web/icons';
import type { ReactNode } from 'react';

/** Why there is nothing to show of the bot's computer, and, as `children`, the one way forward. */
export function BotComputerUnavailable({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <EmptyState>
      <EmptyState.Header>
        <EmptyState.Media variant="icon">
          <HardDrive />
        </EmptyState.Media>
        <EmptyState.Title>{title}</EmptyState.Title>
        <EmptyState.Description>{description}</EmptyState.Description>
      </EmptyState.Header>
      <EmptyState.Content>{children}</EmptyState.Content>
    </EmptyState>
  );
}
