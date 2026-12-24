/**
 * `resetOptions` for an edit form bound to a live record (`values`): when the
 * record changes under it, the fields nobody edited follow and what was typed
 * stays, still marked as edited. A field set from code counts as typed only
 * with `shouldDirty`. `reset(values)` takes these too, so a Discard names both
 * as `false`.
 */
export const KEEP_TYPED = { keepDirtyValues: true, keepDirty: true } as const;
