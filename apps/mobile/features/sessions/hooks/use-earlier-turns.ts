import type { SessionChat } from '@oppenheimer/frontend-consumer';
import type { StickToBottom } from '@oppenheimer/frontend-mobile';
import { useRef } from 'react';
import type { LayoutChangeEvent, NativeScrollEvent, NativeSyntheticEvent } from 'react-native';
import { fitsItsPane, nearsTop } from '../lib/earlier-turns';

/**
 * A chat's scroll that asks the host for the turns before the ones held as the
 * reader nears the first of them: a session's chat arrives as its last turns.
 * `scroll` is `following` (`useStickToBottom`'s props) with the asking added,
 * for the `ScrollView`. `onEarlierLayout` is for the spinner above the turns,
 * keyed by whether a page is on its way: a chat too short to scroll asks
 * again when one asked for was let go.
 */
export function useEarlierTurns(chat: SessionChat, following: StickToBottom) {
  const heights = useRef({ pane: 0, content: 0 });
  const askIfItFits = () => {
    if (fitsItsPane(heights.current.content, heights.current.pane)) chat.loadOlder();
  };
  return {
    onEarlierLayout: askIfItFits,
    scroll: {
      ...following,
      // The turn on top stays where it is as a page lands. The spinner is
      // child 0: held to that one, the page would push the reader's turn down.
      maintainVisibleContentPosition: { minIndexForVisible: 1 },
      onLayout: (event: LayoutChangeEvent) => {
        heights.current.pane = event.nativeEvent.layout.height;
        askIfItFits();
      },
      onScroll: (event: NativeSyntheticEvent<NativeScrollEvent>) => {
        following.onScroll(event);
        const { contentOffset, layoutMeasurement } = event.nativeEvent;
        if (nearsTop(contentOffset.y, layoutMeasurement.height)) chat.loadOlder();
      },
      onContentSizeChange: (_: number, height: number) => {
        following.onContentSizeChange();
        heights.current.content = height;
        askIfItFits();
      },
    },
  };
}
