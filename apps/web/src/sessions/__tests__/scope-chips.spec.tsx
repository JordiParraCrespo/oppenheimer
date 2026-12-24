import { BranchSelect } from '@oppenheimer/frontend-web';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PlaceSelect } from '../screens/new-session/new-session-form/new-session-place/place-select';
import { RepositoryBranchSelect } from '../screens/new-session/new-session-form/new-session-repositories/repository-branch-select';

/**
 * The three scope chips while their lists are still being read: New session
 * opens cold, and a `disabled` chip there reads as one this workspace may not
 * use. Both halves are asserted, because the second can rot silently: the
 * chip stays pressable, **and** its popup says "Loading …" rather than that
 * nothing matches.
 */
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
  // The kit's i18n concern registers itself on import.
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

afterEach(cleanup);

function chip(name: string) {
  return screen.getByRole('button', { name }) as HTMLButtonElement;
}

function openChip(name: string) {
  fireEvent.click(chip(name));
  return screen.getByRole('listbox');
}

describe('the scope chips', () => {
  it('says the hosts are loading rather than that none match', () => {
    render(
      <PlaceSelect
        hosts={[]}
        hostId={null}
        place="worktree"
        cloudAgent={null}
        hostClouds={[]}
        onHostChange={vi.fn()}
        onPlaceChange={vi.fn()}
        onHostCloudChange={vi.fn()}
        clouds={[]}
        cloud={null}
        onCloudChange={vi.fn()}
        onConnectCloud={vi.fn()}
        onAddHost={vi.fn()}
        loading
      />,
    );

    expect(chip('sessions.new.host.label').disabled).toBe(false);
    const popup = openChip('sessions.new.host.label');
    expect(within(popup).getByText('sessions.new.host.loading')).toBeDefined();
    expect(within(popup).queryByText('sessions.new.host.empty')).toBeNull();
  });

  it('says the repositories are loading rather than that none match', () => {
    render(
      <RepositoryBranchSelect
        repositories={[]}
        value={[]}
        onValueChange={vi.fn()}
        onManage={vi.fn()}
        loading
      />,
    );

    expect(chip('sessions.new.repository.label').disabled).toBe(false);
    const popup = openChip('sessions.new.repository.label');
    expect(within(popup).getByText('sessions.new.repository.loading')).toBeDefined();
    expect(within(popup).queryByText('sessions.new.repository.empty')).toBeNull();
  });

  it('hands the foot row to the caller, which mints before it leaves for GitHub', () => {
    // A button, not a link: the install URL carries a state minted on click, so
    // there is no address to put in an `href` at render.
    const onManage = vi.fn();
    render(
      <RepositoryBranchSelect
        repositories={[]}
        value={[]}
        onValueChange={vi.fn()}
        onManage={onManage}
        loading
      />,
    );

    openChip('sessions.new.repository.label');
    fireEvent.click(screen.getByRole('button', { name: 'common.repositoryAccess.manage' }));
    expect(onManage).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('says there is no GitHub App, with no foot row, when the deployment has none', () => {
    render(<RepositoryBranchSelect repositories={[]} value={[]} onValueChange={vi.fn()} />);

    const popup = openChip('sessions.new.repository.label');
    expect(within(popup).getByText('sessions.new.repository.noApp')).toBeDefined();
    expect(screen.queryByRole('button', { name: 'common.repositoryAccess.manage' })).toBeNull();
  });

  it('says the branches are loading rather than that none match', () => {
    render(<BranchSelect branches={[]} value={null} onValueChange={vi.fn()} loading />);

    expect(chip('common.launch.branch.label').disabled).toBe(false);
    const popup = openChip('common.launch.branch.label');
    expect(within(popup).getByText('common.launch.branch.loading')).toBeDefined();
    expect(within(popup).queryByText('common.launch.branch.empty')).toBeNull();
  });

  it('says a failed branch read failed, with a row that asks again, rather than that none match', () => {
    const onRetry = vi.fn();
    render(
      <BranchSelect branches={[]} value="main" onValueChange={vi.fn()} failed onRetry={onRetry} />,
    );

    const popup = openChip('common.launch.branch.label');
    expect(within(popup).getByText('common.launch.branch.failed')).toBeDefined();
    expect(within(popup).queryByText('common.launch.branch.empty')).toBeNull();
    fireEvent.click(screen.getByText('common.retry'));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it('leads with the repositories picked before it opened, and keeps a new pick in place', () => {
    const repositories = ['alpha', 'beta', 'gamma'].map((name) => ({
      id: name,
      name,
      branches: [{ value: 'main' }],
    }));
    const onValueChange = vi.fn();
    render(
      <RepositoryBranchSelect
        repositories={repositories}
        value={[{ id: 'gamma', branch: 'main' }]}
        onValueChange={onValueChange}
      />,
    );

    const options = within(openChip('sessions.new.repository.label')).getAllByRole('option');
    expect(options.map((option) => option.textContent)).toEqual(['gamma', 'alpha', 'beta']);

    // A second pick adds to the first rather than replacing it.
    fireEvent.click(screen.getByRole('option', { name: 'alpha' }));
    expect(onValueChange).toHaveBeenCalledWith([
      { id: 'gamma', branch: 'main' },
      { id: 'alpha', branch: 'main' },
    ]);
  });

  it('leads the branch list with the current branch', () => {
    render(
      <BranchSelect
        branches={['develop', 'main', 'release'].map((value) => ({ value, label: value }))}
        value="release"
        onValueChange={vi.fn()}
      />,
    );

    const options = within(openChip('common.launch.branch.label')).getAllByRole('option');
    expect(options.map((option) => option.textContent)).toEqual(['release', 'develop', 'main']);
  });

  it('keeps naming a branch picked past the page the API answered, and says how many it left out', () => {
    render(
      <BranchSelect
        branches={['main', 'develop'].map((value) => ({ value, label: value }))}
        value="release-9"
        onValueChange={vi.fn()}
        more={298}
      />,
    );

    const popup = openChip('common.launch.branch.label');
    const options = within(popup).getAllByRole('option');
    expect(options.map((option) => option.textContent)).toEqual(['release-9', 'main', 'develop']);
    expect(within(popup).getByText('common.repositoryPicker.branchesMore')).toBeDefined();
  });

  it('is greyed out only when the screen says so', () => {
    render(
      <PlaceSelect
        hosts={[]}
        hostId={null}
        place="worktree"
        cloudAgent={null}
        hostClouds={[]}
        onHostChange={vi.fn()}
        onPlaceChange={vi.fn()}
        onHostCloudChange={vi.fn()}
        clouds={[]}
        cloud={null}
        onCloudChange={vi.fn()}
        onConnectCloud={vi.fn()}
        onAddHost={vi.fn()}
        disabled
      />,
    );

    expect(chip('sessions.new.host.label').disabled).toBe(true);
  });
});
