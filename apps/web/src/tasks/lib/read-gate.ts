/** A read by id a dialog's form cannot be drawn right without. */
export interface GatedRead {
  isError: boolean;
  error: Error | null;
  refetch: () => unknown;
}

/**
 * Whether a form waits for the reads it needs, and the one to say failed: a
 * read counts only while it is `needed` (its answer is not at hand another
 * way), and the first that failed is named once none is on its way.
 */
export function readGate(
  reads: readonly { needed: boolean; pending: boolean; read: GatedRead }[],
): { waiting: boolean; failed: GatedRead | undefined } {
  const needed = reads.filter((row) => row.needed);
  return {
    waiting: needed.some((row) => row.pending),
    failed: needed.find((row) => row.read.isError)?.read,
  };
}
