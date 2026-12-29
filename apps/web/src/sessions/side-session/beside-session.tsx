import type { ReactNode } from 'react';
import { SideSession } from './side-session';

/** Draws a bot's session beside its chat, its controls in the chat's header: every route of a bot's chat passes this. */
export function besideSession(sessionId: string, controlsIn: HTMLElement | null): ReactNode {
  return <SideSession sessionId={sessionId} controlsIn={controlsIn} />;
}
