import { useMediaQuery } from '@oppenheimer/design-system-web';
import { useStoredFold } from '@oppenheimer/frontend-web';
import { useState } from 'react';

/**
 * Where the reader's choice to show a bot chat's activity panel is kept on
 * this device, for every bot's chat. The list holds the id once the panel is
 * closed, so a reader who never closed it sees it where there is room.
 */
const ACTIVITY_PANEL_KEY = 'oppenheimer.bots.activityPanelClosed';
const ACTIVITY_PANEL_ID = 'chat';

/** The `xl` breakpoint, from which the chat's column classes put the panel beside it. */
const BESIDE = '(min-width: 80rem)';

/**
 * Whether the activity panel shows; the bot's face switches it. Where the
 * window has room for it beside the chat that is the kept choice. In a narrower
 * one it covers the chat (`coversChat`), so a chat opens without it, and it
 * shows once asked for there, until it is closed or the window has room again.
 */
export function useActivityPanelShown() {
  const beside = useMediaQuery(BESIDE, true);
  const { open, setOpen } = useStoredFold(ACTIVITY_PANEL_KEY, ACTIVITY_PANEL_ID);
  const [asked, setAsked] = useState(false);
  if (beside && asked) setAsked(false);
  return beside
    ? { shown: open, setShown: setOpen, coversChat: false }
    : { shown: asked, setShown: setAsked, coversChat: true };
}
