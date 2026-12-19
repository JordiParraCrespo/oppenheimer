import {
  ChipSelectPopup,
  InlineToken,
  Popover,
  PopoverTrigger,
  SearchList,
  type SearchListOption,
} from '@oppenheimer/design-system-web';
import { type ReactNode, useState } from 'react';

/**
 * `ChoiceToken` over a list the workspace grows: the runs list's Automation
 * and Project facets. The same token, blue while it narrows, opening the
 * Bots picker's search list (`SearchList`) rather than radio rows; a pick
 * closes it. A fixed set (a window, a frequency) stays a `ChoiceToken`.
 * With `search`, the API searches: the typed text goes to the caller, whose
 * answer `options` are, and `search.more` says what it left out. `failed`
 * takes its place when the read of the options failed: what failed and Try
 * again, under the rows the token can still offer.
 */
export function SearchChoiceToken({
  label,
  value,
  options,
  dirty,
  searchPlaceholder,
  emptyText,
  search,
  failed,
  onValueChange,
}: {
  label: string;
  value: string;
  options: SearchListOption[];
  dirty?: boolean;
  searchPlaceholder: string;
  emptyText: (query: string) => string;
  search?: {
    onQueryChange: (query: string) => void;
    loading: boolean;
    loadingText: string;
    more?: ReactNode;
  };
  /** The options' read failed: what failed and the way to try again. */
  failed?: ReactNode;
  onValueChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        // The field empties with the popup: so does the search it asked for.
        if (!next) search?.onQueryChange('');
      }}
    >
      <PopoverTrigger
        render={
          <InlineToken size="sm" dirty={dirty} open={open} title={label} className="max-w-52" />
        }
      >
        {label}
      </PopoverTrigger>
      <ChipSelectPopup density="menu" align="end" className="p-0">
        <SearchList
          options={options}
          value={value}
          onPick={(option) => {
            onValueChange(option.value);
            setOpen(false);
          }}
          searchPlaceholder={searchPlaceholder}
          emptyText={emptyText}
          {...search}
          more={failed ?? search?.more}
        />
      </ChipSelectPopup>
    </Popover>
  );
}
