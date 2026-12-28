/// <reference path="../lib/novnc.d.ts" />
import type { CursorImage } from '@novnc/novnc';
import { useElement } from '@oppenheimer/design-system-web';
import { useRef, useState } from 'react';
import {
  type DesktopChannel,
  type DesktopViewState,
  desktopRetryDelay,
  isFinalDesktopStatus,
} from '../lib/desktop-channel';
import { HostPointerOverlay } from '../lib/host-pointer';
import { loadRfb } from '../lib/load-novnc';

const CONNECTING: DesktopViewState = { status: 'connecting', control: false, refusal: null };

/**
 * A desktop on screen: noVNC drawing into the element `screenRef` is on, over a
 * channel from `connect`, dialled again with a growing wait while the host is
 * away or the dial dropped, and never after a final answer until `retry`.
 * While the reader watches, the host's pointer is drawn into `pointerRef`'s
 * canvas, over the screen (`HostPointerOverlay`).
 *
 * noVNC and the channel's socket live as long as that element, one pair per
 * dial. noVNC loads with the first desktop shown.
 */
export function useDesktop(connect: () => Promise<DesktopChannel>) {
  const pointerRef = useRef<HTMLCanvasElement>(null);
  const channelRef = useRef<DesktopChannel | null>(null);
  const [state, setState] = useState<DesktopViewState>(CONNECTING);
  const [generation, setGeneration] = useState(0);

  // `generation` is in the deps so a retry rebuilds the desktop, even with the same factory.
  const screenRef = useElement<HTMLDivElement>(
    (target) => {
      let disposed = false;
      let attempt = 0;
      let latest = CONNECTING;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let teardown: (() => void) | null = null;

      const again = () => {
        if (disposed || isFinalDesktopStatus(latest.status)) return;
        timer = setTimeout(() => void dial(), desktopRetryDelay(attempt));
        attempt += 1;
      };

      const dial = async () => {
        latest = { ...latest, status: 'connecting' };
        setState(latest);
        // noVNC first, the dial after it: a dial is under way from `connect`
        // on, and noVNC must be ready to take its first byte.
        let RFB: Awaited<ReturnType<typeof loadRfb>>;
        let channel: DesktopChannel;
        try {
          RFB = await loadRfb();
          channel = await connect();
        } catch {
          latest = { ...latest, status: 'dropped' };
          setState(latest);
          again();
          return;
        }
        const pointerCanvas = pointerRef.current;
        if (disposed || !pointerCanvas) {
          channel.close();
          return;
        }
        let rfb: InstanceType<typeof RFB> | null = null;
        const pointer = new HostPointerOverlay(pointerCanvas, target);
        const offState = channel.onState((next) => {
          latest = next;
          setState(next);
          if (rfb) rfb.viewOnly = !next.control;
          pointer.setWatching(next.status === 'live' && !next.control);
          if (next.status === 'live') attempt = 0;
        });
        const offPointer = channel.onPointer((at) => pointer.setPointer(at));
        const off = () => {
          offState();
          offPointer();
          pointer.dispose();
        };
        // A dial that already ended (refused, no ticket, the host away) is
        // answered by its state; noVNC refuses a closed channel.
        if (channel.readyState === 'closed') {
          off();
          again();
          return;
        }
        try {
          rfb = new RFB(target, channel, { shared: true });
        } catch {
          off();
          channel.close();
          latest = { ...latest, status: 'dropped' };
          setState(latest);
          again();
          return;
        }
        channelRef.current = channel;
        rfb.scaleViewport = true;
        rfb.resizeSession = false;
        rfb.viewOnly = !latest.control;
        rfb.background = 'transparent';
        const live = rfb;
        const onCursor = (event: Event) =>
          pointer.setShape((event as CustomEvent<CursorImage>).detail);
        live.addEventListener('cursorimage', onCursor);
        const onDisconnect = () => {
          live.removeEventListener('cursorimage', onCursor);
          off();
          teardown = null;
          if (channelRef.current === channel) channelRef.current = null;
          again();
        };
        live.addEventListener('disconnect', onDisconnect);
        teardown = () => {
          live.removeEventListener('disconnect', onDisconnect);
          live.removeEventListener('cursorimage', onCursor);
          off();
          live.disconnect();
          channel.close();
        };
      };

      void dial();
      return () => {
        disposed = true;
        clearTimeout(timer);
        teardown?.();
        channelRef.current = null;
      };
    },
    [connect, generation],
  );

  return {
    screenRef,
    pointerRef,
    state,
    /** Take control of the desktop, or go back to watching it. */
    setControl: (control: boolean) => channelRef.current?.setControl(control),
    /** Dial again after a final answer: the host's owner may have fixed it. */
    retry: () => setGeneration((n) => n + 1),
  };
}
