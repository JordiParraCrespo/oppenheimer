import type {
  ChatAskedImage,
  ChatImageState,
  ChatTranscriptImage,
} from '@oppenheimer/frontend-consumer';
import { useLatest, useSubscription } from '@oppenheimer/frontend-core/react';
import type { ChatGalleryImage } from '@oppenheimer/frontend-web';
import { useState, useSyncExternalStore } from 'react';
import { useDrawnChat } from './use-drawn-chat';

const NONE: ReadonlyMap<string, ChatImageState> = new Map();
const NO_CHAT = () => () => {};
const noImages = () => NONE;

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
  const states = useSyncExternalStore(
    store?.subscribe ?? NO_CHAT,
    store?.snapshot ?? noImages,
    store?.snapshot ?? noImages,
  );
  const [element, setElement] = useState<HTMLElement | null>(null);
  const asked = images.flatMap((image) => (image.asked ? [image.asked] : []));
  const latest = useLatest(asked);
  // Keyed by the images too: a chat that starts over draws others in the same element.
  const watched = element && asked.length > 0 ? asked.map(({ id }) => id).join() : null;
  useSubscription(watched, () => {
    if (!element) return;
    const askAll = () => {
      for (const image of latest.current) store?.ask(image);
    };
    if (typeof IntersectionObserver === 'undefined') return askAll();
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) askAll();
    });
    observer.observe(element);
    return () => observer.disconnect();
  });
  const retry = (image: ChatAskedImage) => store?.retry(image);
  return {
    ref: setElement,
    tiles: images.map((image, index) => ({
      key: image.asked?.id ?? `${index}`,
      ...tileOf(image, states, retry),
    })),
  };
}

function tileOf(
  { src, asked }: ChatTranscriptImage,
  states: ReadonlyMap<string, ChatImageState>,
  retry: (image: ChatAskedImage) => void,
): Pick<ChatGalleryImage, 'src' | 'failed' | 'onRetry'> {
  if (!asked) return { src: src ?? undefined };
  const state = states.get(asked.id);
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
