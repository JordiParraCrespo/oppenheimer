import { useStoredFold } from '@oppenheimer/frontend-web';

/**
 * Where the reader's choice to show a bot chat's activity panel is kept on
 * this device, for every bot's chat. The list holds the id once the panel is
 * closed, so a reader who never closed it sees it.
 */
const ACTIVITY_PANEL_KEY = 'oppenheimer.bots.activityPanelClosed';
const ACTIVITY_PANEL_ID = 'chat';

/** Whether the activity panel shows beside the chat; the bar's button switches it. */
export function useActivityPanelShown() {
  const { open, setOpen } = useStoredFold(ACTIVITY_PANEL_KEY, ACTIVITY_PANEL_ID);
  return { shown: open, setShown: setOpen };
}
