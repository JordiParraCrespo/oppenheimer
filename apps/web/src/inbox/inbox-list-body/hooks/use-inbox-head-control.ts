import { useIsMobile } from '@oppenheimer/design-system-web';

/**
 * The size of the list head's buttons: the sidebar's quiet glyphs from
 * 768px, as Sessions' head has them, and a phone's tap size where the head
 * is the page's top edge.
 */
export function useInboxHeadControl(): 'xs' | 'sm' {
  return useIsMobile() ? 'sm' : 'xs';
}
