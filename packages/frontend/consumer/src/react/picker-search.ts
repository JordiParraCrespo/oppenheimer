'use client';

import { CORE_CONFIG } from '@oppenheimer/frontend-core/config';
import { useOnUnmount } from '@oppenheimer/frontend-core/react';
import { useRef, useState } from 'react';

/** A picker's first matches: past them, the reader types more. */
export const PICKER_OPTIONS_LIMIT = 20;

/**
 * The typed text of a picker's search, settled: `search` takes each change,
 * and `term` (trimmed) follows once typing stops, so the API is asked once a
 * pause rather than once a keystroke. An emptied field (the popup closing) is
 * the first page at once, and a term typed after another replaces it.
 */
export function useSettledSearch(): { term: string; search: (text: string) => void } {
  const [term, setTerm] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useOnUnmount(() => clearTimeout(timer.current));
  return {
    term,
    search: (text: string) => {
      clearTimeout(timer.current);
      const next = text.trim();
      if (!next) return setTerm('');
      timer.current = setTimeout(() => setTerm(next), CORE_CONFIG.input.searchDebounceMs);
    },
  };
}

/**
 * What a typed picker hands its screen: `search` takes each change of the
 * typed text; `query` is the settled search `items` answer (empty for the
 * first page); `more` is how many match past them; `failed` is a read that
 * failed, never drawn as no rows, and `retry` asks again.
 */
export interface PickerRead<T> {
  search: (text: string) => void;
  query: string;
  items: T[];
  more: number;
  loading: boolean;
  failed: Error | null;
  retry: () => void;
}

/** A page the API answered for a picker: its rows and how many match in all. */
interface PickerAnswer<T> {
  data: { items: T[]; total: number } | undefined;
  isPending: boolean;
  isError: boolean;
  error: Error | null;
  refetch: () => unknown;
}

/** A picker's read of `answer`, the page asked for the `settled` search. */
export function pickerReadOf<T>(
  settled: { term: string; search: (text: string) => void },
  answer: PickerAnswer<T>,
): PickerRead<T> {
  const items = answer.data?.items ?? [];
  return {
    search: settled.search,
    query: settled.term,
    items,
    more: Math.max(0, (answer.data?.total ?? 0) - items.length),
    loading: answer.isPending,
    failed: answer.isError ? answer.error : null,
    retry: () => void answer.refetch(),
  };
}
