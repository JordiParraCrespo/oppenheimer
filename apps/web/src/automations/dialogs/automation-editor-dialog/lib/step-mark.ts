/** The colours of a step's mark: its tick once done, its number while open, or its number to come. */
export function markTone(ticked: boolean, open: boolean): string {
  if (ticked) return 'bg-success text-popover';
  return open ? 'bg-fg text-popover' : 'bg-border-subtle text-fg-muted';
}
