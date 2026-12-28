/**
 * What the relay calls with a runner's hello: the sessions the host holds, so
 * the control plane can reconcile against its own rows rather than replay a
 * queue (`product/design/foundations/protocol.md`, "Hello, heartbeat and hints").
 */
export interface HostReconciliationOutcome {
  /** Sessions owed a launch that the host did not report: dispatched again. */
  redispatched: string[];
  /** Sessions the rows call open that the host no longer holds: recorded stopped. */
  stopped: string[];
  /** Sessions with a close still owed: sent the close again. */
  reclosed: string[];
  /** Sessions the host still runs with a stop owed: sent the stop again. */
  restopped: string[];
}

export interface SessionReconciliationPort {
  reconcile(
    hostId: string,
    /** The runner's process id, which with the epoch keys the entries this writes. */
    runId: string,
    /** The link's epoch: one reconciliation per link, however often it is retried. */
    epoch: number,
    heldSessionIds: readonly string[],
  ): Promise<HostReconciliationOutcome>;

  /**
   * A heartbeat's half of it: the stops the host is owed, against the sessions
   * it says it runs. One no longer listed is confirmed; one still listed well
   * after its stop is sent the stop again.
   */
  settleStops(hostId: string, heldSessionIds: readonly string[]): Promise<void>;
}
