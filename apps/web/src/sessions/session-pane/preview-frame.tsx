import type { ReactNode, TransitionEvent } from 'react';
import type { PreviewPhase } from './lib/preview-phase';

/** The frame's width in each phase it is drawn in. */
const WIDTHS = {
  entering: 'w-110 starting:w-0',
  shown: 'w-110',
  leaving: 'w-0',
} as const satisfies Record<Exclude<PreviewPhase, 'closed'>, string>;

/**
 * The frame the preview pane slides through beside the terminal. Its width
 * runs between nothing and the pane's (`w-110`) on the sidebar's timing; the
 * pane keeps its own width against the frame's right edge, so it moves rather
 * than reflows. On a row narrower than the terminal and the pane (768px
 * beside the sidebar) the frame gives way and the pane narrows to its
 * `min-w-90` rather than overflowing and cutting off its Close. `entering`
 * starts from nothing (`starting:w-0`, the frame's first style), `leaving`
 * keeps the pane drawn while the width closes, and the caller moves on in
 * `onTransitionEnd`.
 */
export function PreviewFrame({
  phase,
  onTransitionEnd,
  children,
}: {
  phase: PreviewPhase;
  onTransitionEnd: (event: TransitionEvent<HTMLElement>) => void;
  children: ReactNode;
}) {
  if (phase === 'closed') return null;
  return (
    <div
      className={`flex min-w-0 justify-end overflow-hidden transition-[width] duration-base ease-standard motion-reduce:transition-none ${WIDTHS[phase]}`}
      onTransitionEnd={onTransitionEnd}
    >
      {children}
    </div>
  );
}
