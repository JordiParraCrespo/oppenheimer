import { cn } from '@oppenheimer/design-system-web';
import { Activity, type ClipboardEvent, type ReactNode } from 'react';

/**
 * The pane's chat, drawn over a terminal's grid, which stays mounted under it
 * at its size so tmux is never resized. It paints the chat's own ground, the
 * terminal's colour (`--chat-ground`), so nothing of the grid shows through
 * and switching views changes no colour. While the terminal shows (`shown`
 * off) the chat is hidden, not gone: its place, what is folded open and a
 * message half written are there when it comes back, and it listens to
 * nothing meanwhile. Its entrances do not run again then (`returning`): they
 * start past their end, so every line stands still where it was.
 */
export function ChatCover({
  shown,
  returning,
  onPasteCapture,
  children,
}: {
  shown: boolean;
  /** The chat is back from behind the terminal (`useChatReturning`). */
  returning: boolean;
  onPasteCapture?: (event: ClipboardEvent<HTMLDivElement>) => void;
  children: ReactNode;
}) {
  return (
    <Activity mode={shown ? 'visible' : 'hidden'}>
      <div
        className={cn(
          'absolute inset-0 bg-chat-ground font-sans text-fg',
          returning && '**:[animation-delay:-1s]!',
        )}
        onPasteCapture={onPasteCapture}
      >
        {children}
      </div>
    </Activity>
  );
}
