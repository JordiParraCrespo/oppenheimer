import type { SessionChat } from '@oppenheimer/frontend-consumer';
import type { StickToBottom } from '@oppenheimer/frontend-mobile';
import { useRef } from 'react';
import type { LayoutChangeEvent, NativeScrollEvent, NativeSyntheticEvent } from 'react-native';
import { nearsTop } from '../lib/nears-top';

/**
 * `useStickToBottom`'s props for a chat, asking the host for the turns before the ones held as the
 * reader nears the first of them: a session's chat arrives as its last turns.
 * The page that comes leaves what they are reading where it is. A chat too
 * short to scroll asks as soon as it is laid out.
 */
export function useEarlierTurns(chat: SessionChat, following: StickToBottom) {
  const pane = useRef(0);
  return {
    ...following,
    maintainVisibleContentPosition: { minIndexForVisible: 0 },
    onLayout: (event: LayoutChangeEvent) => {
      pane.current = event.nativeEvent.layout.height;
    },
    onScroll: (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      following.onScroll(event);
      const { contentOffset, layoutMeasurement } = event.nativeEvent;
      if (nearsTop(contentOffset.y, layoutMeasurement.height)) chat.loadOlder();
    },
    onContentSizeChange: (_: number, height: number) => {
      following.onContentSizeChange();
      if (pane.current > 0 && height <= pane.current) chat.loadOlder();
    },
  };
}
