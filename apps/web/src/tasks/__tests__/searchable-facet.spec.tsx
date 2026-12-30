import { SearchableFacetSelect } from '@oppenheimer/design-system-web';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';

/**
 * Plan's Milestone pill searches on the API: the text typed in it narrows the
 * options the caller reads. A pick closes the popup and empties its field, so
 * it must also take the search back to nothing; a regression closed a pick
 * past that, and the pill reopened on an empty field over a list still
 * narrowed by the old text.
 */
afterEach(cleanup);

const MILESTONES = [
  { value: 'all', label: 'All milestones' },
  { value: 'alpha', label: 'Alpha' },
  { value: 'beta', label: 'Beta' },
];

function Pill() {
  const [value, setValue] = useState('all');
  const [query, setQuery] = useState('');
  const options = MILESTONES.filter(
    (option, index) => index === 0 || option.label.toLowerCase().includes(query.toLowerCase()),
  );
  return (
    <SearchableFacetSelect
      variant="pill"
      label="Milestone"
      options={options}
      value={value}
      onValueChange={setValue}
      searchPlaceholder="Search milestones"
      emptyText={(text) => `Nothing matches ${text}`}
      search={{ onQueryChange: setQuery }}
    />
  );
}

const rows = () => screen.getAllByRole('option').map((row) => row.textContent);

describe('SearchableFacetSelect over an API search', () => {
  it('reopens after a pick on the whole list, not the one the old text narrowed', () => {
    render(<Pill />);
    fireEvent.click(screen.getByRole('button', { name: 'Milestone' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Search milestones' }), {
      target: { value: 'bet' },
    });
    expect(rows()).toEqual(['All milestones', 'Beta']);

    fireEvent.click(screen.getByRole('option', { name: 'Beta' }));
    fireEvent.click(screen.getByRole('button', { name: 'Milestone' }));

    expect(
      (screen.getByRole('combobox', { name: 'Search milestones' }) as HTMLInputElement).value,
    ).toBe('');
    expect(rows()).toEqual(['All milestones', 'Alpha', 'Beta']);
  });
});
