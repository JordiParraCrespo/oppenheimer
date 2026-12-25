/**
 * `resetOptions` for an edit form bound to a live record (`values`): when the
 * record changes under it, the fields nobody edited follow and what was typed
 * stays, still marked as edited. A field set from code counts as typed only
 * with `shouldDirty`.
 */
export const KEEP_TYPED = { keepDirtyValues: true, keepDirty: true } as const;

/**
 * For such a form's own `reset(values, …)`, on Discard and on what a save
 * answered: every field takes `values`. `reset` alone takes `resetOptions`
 * too, and would keep what was typed.
 */
export const DROP_TYPED = { keepDirtyValues: false, keepDirty: false } as const;
