import { useOncePer } from '@oppenheimer/frontend-core/react';
import type { UseFormReturn } from 'react-hook-form';
import type { ProfileFormValues } from '../profile-form';

/**
 * Ends the edit of a field whose saved value caught up with what was typed
 * (the same change saved from another device). React Hook Form keeps the edits
 * through new `values` but never compares them again, so the field would stay
 * an edit and hold back every later refresh.
 */
export function useSettledFields(
  {
    getValues,
    getFieldState,
    resetField,
  }: Pick<UseFormReturn<ProfileFormValues>, 'getValues' | 'getFieldState' | 'resetField'>,
  { firstName, lastName, username }: ProfileFormValues,
) {
  // Called after `useForm`, so its own reset to the new values has already run.
  useOncePer(JSON.stringify([firstName, lastName, username]), () => {
    const saved = { firstName, lastName, username };
    for (const name of ['firstName', 'lastName', 'username'] as const) {
      if (getFieldState(name).isDirty && getValues(name) === saved[name]) resetField(name);
    }
  });
}
