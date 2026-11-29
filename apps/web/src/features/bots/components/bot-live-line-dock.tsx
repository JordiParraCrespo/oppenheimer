import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useLiveLineDock } from '@/features/bots/hooks/use-live-line-dock';

/**
 * The live line, drawn in the chat's dock above the composer
 * (`LiveLineDockContext`), or where it stands when the chat has none.
 */
export function BotLiveLineDock({ children }: { children: ReactNode }) {
  const dock = useLiveLineDock();
  return dock ? createPortal(children, dock) : children;
}
