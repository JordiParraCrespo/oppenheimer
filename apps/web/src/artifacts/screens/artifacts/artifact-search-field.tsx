import { Input } from '@oppenheimer/design-system-web';
import { Search } from '@oppenheimer/design-system-web/icons';
import { useSearchDraft } from '@oppenheimer/frontend-web';

/**
 * The search over Artifacts' titles. It owns the half-typed word and hands
 * the gallery the settled one, once per burst of typing, so a keystroke
 * renders this field and not the cards. Escape clears it. It stands in the
 * filter row beside `sm` facets, so it takes their rung.
 */
export function ArtifactSearchField({
  value,
  onChange,
  label,
}: {
  /** The settled search, as the address keeps it. */
  value: string;
  onChange: (query: string) => void;
  label: string;
}) {
  const { draft, type } = useSearchDraft({ value, onChange });

  return (
    <Input
      type="search"
      size="sm"
      pill
      className="w-60 max-w-full"
      inputClassName="[&::-webkit-search-cancel-button]:appearance-none"
      leading={<Search className="size-3.5" aria-hidden />}
      value={draft}
      onChange={(event) => type(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === 'Escape') type('');
      }}
      placeholder={label}
      aria-label={label}
    />
  );
}
