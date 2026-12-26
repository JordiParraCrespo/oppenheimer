import { AttentionClock, type AttentionState } from '@oppenheimer/frontend-consumer';
import { useRecordSessionAttention } from '@oppenheimer/frontend-consumer/react';
import { useUserSettings } from '@oppenheimer/frontend-core/react';
import { ATTENTION_IDLE_SECONDS } from '@oppenheimer/shared/schemas/profile';
import { Duration } from '@oppenheimer/shared/time';
import { useEffect, useRef } from 'react';

/** How often the clock counts while nothing changes. */
const TICK_MS = 5_000;
/**
 * An interval between ticks past this counts nothing: the timer stopped, so
 * the machine slept or the page was frozen.
 */
const MAX_GAP_MS = 60_000;
/** How often a clock that moved sends its totals. */
const SEND_MS = 30_000;
/** The input that says the person is at the session. */
const INPUT_EVENTS = ['keydown', 'pointerdown', 'pointermove', 'wheel', 'touchstart'] as const;
/**
 * Input is heard on the way down: the terminal stops its keys from bubbling,
 * so a listener in the bubble phase never hears typing.
 */
const INPUT_LISTENER = { capture: true, passive: true } as const;

/**
 * Counts the person's time on a session while its pane is drawn: open while
 * the tab is visible, attended while the window also has focus and their last
 * key, click, scroll, move or touch was at most their idle threshold ago
 * (Settings, Profile). Each drawing is a span with its own id; its totals per
 * hour go to the API every 30 seconds while they grow, when the pane goes, and
 * as the tab is hidden or closed, with `keepalive` so that last send outlives
 * the page. A failed send is not retried on its own: its hours go out with
 * the next one. With `enabled` false (the session drawn on an Inbox
 * card) nothing is counted.
 */
export function useSessionAttention(sessionId: string, enabled = true): void {
  const record = useRecordSessionAttention();
  const { data: settings } = useUserSettings();
  const idleMs = Duration.seconds(
    settings?.attentionIdleSeconds ?? ATTENTION_IDLE_SECONDS.default,
  ).toMilliseconds();
  // Read by the clock at each tick: a new threshold applies without a new span.
  const idle = useRef(idleMs);
  useEffect(() => {
    idle.current = idleMs;
  }, [idleMs]);

  useEffect(() => {
    if (!enabled) return;
    const spanId = crypto.randomUUID();
    let lastInputAt = Date.now();
    const state = (): AttentionState => ({
      visible: document.visibilityState === 'visible',
      focused: document.hasFocus(),
      lastInputAt,
      idleMs: idle.current,
    });
    const clock = new AttentionClock(Date.now(), state(), MAX_GAP_MS);
    const tick = () => clock.tick(Date.now(), state());
    const send = (keepalive = false) => {
      tick();
      if (!clock.moved) return;
      const buckets = clock.buckets();
      if (buckets.length === 0) return;
      clock.markSent(buckets);
      record(sessionId, spanId, buckets, keepalive).catch(() => clock.markUnsent(buckets));
    };
    // The interval up to this input counts under the state held before it,
    // so the input is noted first and the tick holds it from now on.
    const onInput = () => {
      lastInputAt = Date.now();
      tick();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') send(true);
      else tick();
    };
    const onPageHide = () => send(true);

    for (const name of INPUT_EVENTS) window.addEventListener(name, onInput, INPUT_LISTENER);
    window.addEventListener('focus', tick);
    window.addEventListener('blur', tick);
    window.addEventListener('pagehide', onPageHide);
    document.addEventListener('visibilitychange', onVisibility);
    const ticking = window.setInterval(tick, TICK_MS);
    const sending = window.setInterval(() => send(), SEND_MS);
    return () => {
      window.clearInterval(ticking);
      window.clearInterval(sending);
      for (const name of INPUT_EVENTS) window.removeEventListener(name, onInput, INPUT_LISTENER);
      window.removeEventListener('focus', tick);
      window.removeEventListener('blur', tick);
      window.removeEventListener('pagehide', onPageHide);
      document.removeEventListener('visibilitychange', onVisibility);
      send(true);
    };
  }, [sessionId, enabled, record]);
}
