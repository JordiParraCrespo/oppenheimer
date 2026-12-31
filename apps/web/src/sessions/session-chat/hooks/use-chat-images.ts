import { useElement } from '@oppenheimer/design-system-web';
import type {
  ChatAskedImage,
  ChatImageState,
  ChatTranscriptImage,
} from '@oppenheimer/frontend-consumer';
import type { ChatGalleryImage } from '@oppenheimer/frontend-web';
import { useState, useSyncExternalStore } from 'react';
import { useDrawnChat } from './use-drawn-chat';

type Held = ChatImageState | undefined;

const NO_CHAT = () => () => {};

/**
 * Reads where the images named stand, the same list again while none of them
 * moved: another image of the chat landing redraws nothing here.
 */
function createReader() {
  let held: readonly Held[] = [];
  return (states: ReadonlyMap<string, ChatImageState> | undefined, ids: readonly string[]) => {
    const now = ids.map((id) => states?.get(id));
    const stands = now.length === held.length && now.every((state, at) => state === held[at]);
    if (!stands) held = now;
    return held;
  };
}

/**
 * Images of the chat as the gallery draws them, `ref` on the element they are
 * in: the ones their host only named are asked for once that element comes
 * into view, so an image nobody scrolls to, or in a row nobody opens, is never
 * sent. External store: the chat's `images`.
 */
export function useChatImages(images: readonly ChatTranscriptImage[]): {
  ref: (element: HTMLElement | null) => void;
  tiles: Omit<ChatGalleryImage, 'name'>[];
} {
  const store = useDrawnChat()?.images;
  const [read] = useState(createReader);
  const ids = images.map(({ asked }) => asked?.id ?? '');
  const snapshot = () => read(store?.snapshot(), ids);
  const states = useSyncExternalStore(store?.subscribe ?? NO_CHAT, snapshot, snapshot);
  // Keyed by the images too: a chat that starts over draws others in the same element.
  const ref = useElement<HTMLElement>(
    (element) => {
      const asked = images.flatMap((image) => (image.asked ? [image.asked] : []));
      if (!store || asked.length === 0) return;
      const askAll = () => {
        for (const image of asked) store.ask(image);
      };
      if (typeof IntersectionObserver === 'undefined') return askAll();
      const observer = new IntersectionObserver((entries) => {
        if (entries.some((entry) => entry.isIntersecting)) askAll();
      });
      observer.observe(element);
      return () => observer.disconnect();
    },
    [store, ids.join()],
  );
  const retry = (image: ChatAskedImage) => store?.retry(image);
  return {
    ref,
    tiles: images.map((image, index) => ({
      key: image.asked?.id ?? `${index}`,
      ...tileOf(image, states[index], retry),
    })),
  };
}

function tileOf(
  { src, asked }: ChatTranscriptImage,
  state: Held,
  retry: (image: ChatAskedImage) => void,
): Pick<ChatGalleryImage, 'src' | 'failed' | 'onRetry'> {
  if (!asked) return { src: src ?? undefined };
  switch (state?.status) {
    case 'ready':
      return { src: state.src };
    case 'failed':
      return { failed: true, onRetry: () => retry(asked) };
    case 'missing':
      return { failed: true };
    default:
      return {};
  }
}
