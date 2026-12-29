import {
  CircleAlert,
  CircleCheck,
  CircleDashed,
  Hand,
  LoaderCircle,
} from '@oppenheimer/design-system-web/icons';
import type { SessionDotTone } from '@oppenheimer/frontend-consumer';
import type { ReactNode } from 'react';

const TURNING = <LoaderCircle aria-hidden className="motion-safe:animate-spin" />;

const GLYPHS: Record<SessionDotTone, ReactNode> = {
  waiting: <Hand aria-hidden />,
  failed: <CircleAlert aria-hidden className="text-danger" />,
  running: TURNING,
  pending: TURNING,
  ready: <CircleCheck aria-hidden />,
  idle: <CircleDashed aria-hidden />,
  done: <CircleCheck aria-hidden />,
};

/** What a session is going through, as a glyph beside its name in a bot's chat and panel. */
export function SessionGlyph({ tone }: { tone: SessionDotTone }) {
  return GLYPHS[tone];
}
