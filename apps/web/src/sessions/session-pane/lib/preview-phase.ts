/**
 * Where the preview pane beside a session is in its slide. A pane the reader
 * opens is `entering` until its width transition ends, one they close is
 * `leaving` (still drawn) until it ends; a pane stored open on this device
 * starts `shown`, so a reload does not slide it in again.
 */
export type PreviewPhase = 'closed' | 'entering' | 'shown' | 'leaving';

/**
 * The phase a toggle puts the pane in. With reduced motion (`instant`) there
 * is no transition to wait for, so it lands on the end state.
 */
export function phaseToward(open: boolean, instant: boolean): PreviewPhase {
  if (instant) return open ? 'shown' : 'closed';
  return open ? 'entering' : 'leaving';
}
