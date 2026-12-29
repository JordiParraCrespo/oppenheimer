/** Calls `then` when this process has heard nothing, from a socket or a child, for `ms` or somewhat longer. */
export function whenQuiet(ms, then) {
  let heardBefore;
  const timer = setInterval(() => {
    // A timer is no event, so this one does not hear itself.
    const { events } = performance.nodeTiming.uvMetricsInfo;
    if (events === heardBefore) {
      clearInterval(timer);
      then();
    }
    heardBefore = events;
  }, ms);
}
