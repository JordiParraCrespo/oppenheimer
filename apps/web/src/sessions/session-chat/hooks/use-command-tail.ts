import { tailLinesOf } from '@oppenheimer/frontend-consumer';
import { useSyncExternalStore } from 'react';
import { useDrawnChat } from './use-drawn-chat';

const NO_CHAT = () => () => {};
/** Lines kept apart in the one string a snapshot compares by value. */
const SEPARATOR = '\n';

/**
 * The last lines a running command printed, as the agent's screen shows
 * them (`ChatActivity.tail`), for the call whose command it is; none when
 * the screen shows another command's or none. External store: the
 * `SessionChat`. Read as one string, so the clock beside the spinner, which
 * moves every second, redraws nothing here while the lines stand.
 */
export function useCommandTail(command: string | null): readonly string[] | null {
  const chat = useDrawnChat();
  const read = () => {
    const lines = chat ? tailLinesOf(chat.snapshot().activity?.tail, command) : null;
    return lines ? lines.join(SEPARATOR) : null;
  };
  const text = useSyncExternalStore(chat?.subscribe ?? NO_CHAT, read, read);
  if (text === null) return null;
  return text === '' ? [] : text.split(SEPARATOR);
}
