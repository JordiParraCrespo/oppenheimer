/** The corners an avatar takes, and the placeholder that stands in for one. */
export const AVATAR_RADIUS_CLASS = {
  pill: 'rounded-pill',
  xs: 'rounded-xs',
  sm: 'rounded-sm',
  md: 'rounded-md',
  lg: 'rounded-lg',
  // Not a rung: a big character's corner, which grows with it.
  face: 'rounded-[30%]',
} as const;
