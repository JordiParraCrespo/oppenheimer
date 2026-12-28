import { type TransitionEvent, useState } from 'react';
import { rememberPreviewOpen, storedPreviewOpen } from '../../lib/preview-open';
import { type PreviewPhase, phaseToward } from '../lib/preview-phase';

/**
 * Opening and closing the preview pane beside a session: where it is in its
 * slide, kept open or closed on this device.
 */
export function usePreviewPane() {
  const [phase, setPhase] = useState<PreviewPhase>(() =>
    storedPreviewOpen() ? 'shown' : 'closed',
  );
  const open = phase === 'entering' || phase === 'shown';
  const toggle = (next: boolean) => {
    rememberPreviewOpen(next);
    const instant = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    setPhase(phaseToward(next, instant));
  };
  // Only `entering` and `leaving` run a transition of the frame's own.
  const onTransitionEnd = (event: TransitionEvent<HTMLElement>) => {
    if (event.target === event.currentTarget) setPhase(open ? 'shown' : 'closed');
  };
  return { phase, open, toggle, onTransitionEnd };
}
