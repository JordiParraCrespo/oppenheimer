import { changedFields } from '@oppenheimer/frontend-core';
import { useOncePer } from '@oppenheimer/frontend-core/react';
import { useRef } from 'react';
import type { FieldPath, FieldValues, UseFormReturn } from 'react-hook-form';
import { KEEP_TYPED } from '../lib/keep-typed';

/** What a form knows when its record changes under it. */
export interface LiveEdit<T extends FieldValues> {
  /** The form as it shows now, edits included. */
  shown: T;
  /** The record as it was just read. */
  saved: T;
  edited: (name: FieldPath<T>) => boolean;
}

/**
 * Keeps an edit form on the live record, for a form where one field limits
 * another (a time needs its day). The form starts from `values` as its
 * `defaultValues`. When they change, the fields nobody edited follow and what
 * was typed stays, as with `KEEP_TYPED`; `holds` names the unedited fields
 * that stay as shown too, because following would not fit what was typed.
 * React Hook Form's own `values` decides each field alone, so it cannot.
 */
export function useLiveValues<T extends FieldValues, C, O>(
  form: UseFormReturn<T, C, O>,
  values: T,
  holds: (edit: LiveEdit<T>) => readonly FieldPath<T>[],
) {
  const { getFieldState, getValues, reset, setValue } = form;
  const seen = useRef(values);

  useOncePer(values, () => {
    if (Object.keys(changedFields(seen.current, values)).length === 0) return;
    seen.current = values;
    const held = holds({
      shown: getValues(),
      saved: values,
      edited: (name) => getFieldState(name).isDirty,
    }).map((name) => [name, getValues(name)] as const);
    reset(values, { ...KEEP_TYPED, keepFieldsRef: true });
    for (const [name, value] of held) setValue(name, value, { shouldDirty: true });
  });
}
