import { act, renderHook } from '@testing-library/react';
import { useForm } from 'react-hook-form';
import { expect, it } from 'vitest';
import { useLiveValues } from './use-live-values';

/** Regression: a day cleared elsewhere left the time typed here without its day. */

interface Values {
  title: string;
  day: string | null;
  time: string | null;
}
const saved: Values = { title: 'Ship', day: '2026-12-30', time: '09:00' };
const TOGETHER = [['day', 'time']] as const;

function mount() {
  return renderHook(
    ({ values }) => {
      const form = useForm<Values>({ defaultValues: values });
      useLiveValues(form, values, TOGETHER);
      return form;
    },
    { initialProps: { values: saved } },
  );
}

it('follows what nobody edited', () => {
  const { result, rerender } = mount();
  act(() => result.current.setValue('title', 'Mine', { shouldDirty: true }));
  rerender({ values: { title: 'Theirs', day: null, time: null } });
  expect(result.current.getValues()).toEqual({ title: 'Mine', day: null, time: null });
});

it('keeps a group as shown once one of its fields is edited, over every later read', () => {
  const { result, rerender } = mount();
  act(() => result.current.setValue('time', '11:00', { shouldDirty: true }));
  rerender({ values: { title: 'Theirs', day: null, time: null } });
  const kept = { day: '2026-12-30', time: '11:00' };
  expect(result.current.getValues()).toEqual({ title: 'Theirs', ...kept });
  rerender({ values: { title: 'Again', day: '2027-01-05', time: null } });
  expect(result.current.getValues()).toEqual({ title: 'Again', ...kept });
});
