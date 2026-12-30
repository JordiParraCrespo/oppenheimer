/**
 * How long this thread computed to finish `run`, in milliseconds. A test that
 * bounds the work of a hostile input reads this rather than the clock, which also
 * counts the time a busy machine gave to other processes.
 */
export function cpuMillisOf(run: () => void): number {
  const before = process.threadCpuUsage();
  run();
  const { user, system } = process.threadCpuUsage(before);
  return (user + system) / 1_000;
}
