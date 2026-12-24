import { useEffect, useRef } from 'react';
import type { FieldPath, FieldValues, UseFormReturn } from 'react-hook-form';
import { changedFields } from '../lib/changed-fields';
import { KEEP_TYPED } from '../lib/keep-typed';

/**
 * Keeps an edit form on the live record, for a form with fields that are one
 * setting (a day and its time). The form starts from `values` as its
 * `defaultValues`. When they change, the fields nobody edited follow and what
 * was typed stays, as with `KEEP_TYPED`; and in each group of `together`, one
 * edited field keeps the others as shown, so the form never holds half of
 * each writer's setting.
 */
export function useLiveValues<T extends FieldValues, C, O>(
  form: UseFormReturn<T, C, O>,
  values: T,
  together: readonly (readonly FieldPath<T>[])[],
) {
  const { getFieldState, getValues, reset, setValue } = form;
  const seen = useRef(values);

  useEffect(() => {
    if (Object.keys(changedFields(seen.current, values)).length === 0) return;
    seen.current = values;
    const held = together
      .filter((group) => group.some((name) => getFieldState(name).isDirty))
      .flat()
      .map((name) => [name, getValues(name)] as const);
    reset(values, { ...KEEP_TYPED, keepFieldsRef: true });
    for (const [name, value] of held) setValue(name, value, { shouldDirty: true });
  }, [values, together, getFieldState, getValues, reset, setValue]);
}
