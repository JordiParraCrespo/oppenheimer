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
   * A heartbeat's half of it: what reads stopped against the sessions the host
   * says it runs. An owed stop is confirmed for one it has built and no longer
   * lists, and sent again for one still listed well after it; one listed with
   * no stop owed is recorded running.
   */
  settleStops(hostId: string, heldSessionIds: readonly string[]): Promise<void>;
}
