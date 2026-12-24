import { ChipSelectItem, ChipSelectList } from '@oppenheimer/design-system-web';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PlaceSelect } from '../screens/new-session/new-session-form/new-session-place/place-select';

/**
 * The place chip picks a host and where on it in one go: a host opens its
 * Start in pane, and the place picked there carries the host with it. A
 * regression that picked the place alone would start the session on the
 * host the chip showed before.
 */
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
  // The kit's i18n concern registers itself on import.
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

afterEach(cleanup);

function openTab(name: 'hosts' | 'clouds') {
  fireEvent.click(screen.getByRole('tab', { name: new RegExp(`sessions.new.where.${name}`) }));
}

const HOSTS = [
  { value: 'host-1', label: 'mac-studio', online: true },
  { value: 'host-2', label: 'optimus', online: false },
  { value: 'host-3', label: 'old-box', online: true },
];

// As the section judges them: mac-studio can, the other two cannot.
const START_FROM = [
  { ...HOSTS[0], disabled: false, description: 'ana@example.com' },
  { ...HOSTS[1], disabled: true, description: 'Offline' },
  { ...HOSTS[2], disabled: true, description: 'This runner can’t start it' },
];

const CLOUDS = [
  {
    value: 'cursor' as const,
    agent: 'cursor' as const,
    label: 'Cursor',
    description: 'ana@example.com',
    connected: true,
  },
];

// Codex's cloud starts from none of them: no host has a runner that takes it.
const CODEX_START_FROM = HOSTS.map((host) => ({
  ...host,
  disabled: true,
  description: 'This runner can’t start it',
}));

function renderChip(
  clouds = CLOUDS,
  picked: {
    place: 'worktree' | 'folder' | 'cloud';
    cloud: 'cursor' | null;
    cloudAgent?: 'claude-code' | 'codex';
  } = {
    place: 'worktree',
    cloud: null,
  },
  claudeCloud: (typeof HOSTS)[number] | null = HOSTS[0],
  codexCloud: (typeof HOSTS)[number] | null = null,
  extra: Partial<Parameters<typeof PlaceSelect>[0]> = {},
) {
  const onHostChange = vi.fn();
  const onPlaceChange = vi.fn();
  const onHostCloudChange = vi.fn();
  const onCloudChange = vi.fn();
  const onConnectCloud = vi.fn();
  render(
    <PlaceSelect
      hosts={HOSTS}
      hostId="host-1"
      place={picked.place}
      cloudAgent={picked.place === 'cloud' ? (picked.cloudAgent ?? 'claude-code') : null}
      hostClouds={[
        { agent: 'claude-code', host: claudeCloud, startFrom: START_FROM },
        {
          agent: 'codex',
          host: codexCloud,
          startFrom: codexCloud
            ? START_FROM.map((from) => ({ ...from, description: 'mac' }))
            : CODEX_START_FROM,
        },
      ]}
      clouds={clouds}
      cloud={picked.cloud}
      onHostChange={onHostChange}
      onPlaceChange={onPlaceChange}
      onHostCloudChange={onHostCloudChange}
      onCloudChange={onCloudChange}
      onConnectCloud={onConnectCloud}
      onAddHost={vi.fn()}
      {...extra}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'sessions.new.host.label' }));
  return { onHostChange, onPlaceChange, onHostCloudChange, onCloudChange, onConnectCloud };
}

describe('PlaceSelect', () => {
  it('picks the host with the place chosen on its pane', () => {
    const { onHostChange, onPlaceChange } = renderChip();

    fireEvent.click(screen.getByRole('option', { name: 'optimus' }));
    fireEvent.click(screen.getByRole('option', { name: /sessions.new.where.folder.label/ }));

    expect(onHostChange).toHaveBeenCalledWith('host-2');
    expect(onPlaceChange).toHaveBeenCalledWith('folder');
  });

  it('changes only the place on the current host', () => {
    const { onHostChange, onPlaceChange } = renderChip();

    fireEvent.click(screen.getByRole('option', { name: 'mac-studio' }));
    fireEvent.click(screen.getByRole('option', { name: /sessions.new.where.folder.label/ }));

    expect(onHostChange).not.toHaveBeenCalled();
    expect(onPlaceChange).toHaveBeenCalledWith('folder');
  });

  /** Keys as in `ChipSelect`: the arrows walk the list under the search, Enter takes the row. */
  it('picks a host and a place from the keyboard', () => {
    const { onHostChange, onPlaceChange } = renderChip();
    const search = screen.getByRole('combobox', { name: 'sessions.new.host.search' });

    fireEvent.keyDown(search, { key: 'ArrowDown' });
    fireEvent.keyDown(search, { key: 'Enter' });
    // The host's pane opens on a search of its own, and the focus goes with it.
    const paneSearch = document.activeElement as HTMLElement;
    expect(paneSearch.getAttribute('role')).toBe('combobox');
    fireEvent.keyDown(paneSearch, { key: 'ArrowDown' });
    fireEvent.keyDown(paneSearch, { key: 'Enter' });

    expect(onHostChange).toHaveBeenCalledWith('host-2');
    expect(onPlaceChange).toHaveBeenCalledWith('folder');
  });

  /**
   * → opens the lit host as the chevron says it would, ← and Backspace step
   * back out, and Tab moves between Hosts and Cloud. A regression here leaves
   * the reader reaching for the pointer halfway through a keyboard pick.
   */
  it('opens a host with →, steps back with ← and Backspace, and switches tabs with Tab without trapping the focus', () => {
    const { onHostChange, onPlaceChange } = renderChip();
    const search = () => document.activeElement as HTMLInputElement;

    fireEvent.keyDown(search(), { key: 'ArrowDown' });
    fireEvent.keyDown(search(), { key: 'ArrowRight' });
    expect(screen.getByText('sessions.new.where.startIn')).toBeTruthy();

    fireEvent.keyDown(search(), { key: 'ArrowLeft' });
    expect(screen.getByRole('tab', { name: /sessions.new.where.hosts/ })).toBeTruthy();

    fireEvent.keyDown(search(), { key: 'ArrowDown' });
    fireEvent.keyDown(search(), { key: 'ArrowRight' });
    fireEvent.keyDown(search(), { key: 'Backspace' });
    expect(screen.queryByText('sessions.new.where.startIn')).toBeNull();

    fireEvent.keyDown(search(), { key: 'Tab' });
    expect(
      screen.getByRole('tab', { name: /sessions.new.where.clouds/ }).getAttribute('aria-selected'),
    ).toBe('true');
    // On the last tab Tab is the browser's again, so the focus can reach Add host….
    const onward = fireEvent.keyDown(search(), { key: 'Tab' });
    expect(onward).toBe(true);
    fireEvent.keyDown(search(), { key: 'Tab', shiftKey: true });
    expect(
      screen.getByRole('tab', { name: /sessions.new.where.hosts/ }).getAttribute('aria-selected'),
    ).toBe('true');
    expect(fireEvent.keyDown(search(), { key: 'Tab', shiftKey: true })).toBe(true);

    fireEvent.keyDown(search(), { key: 'ArrowDown' });
    fireEvent.keyDown(search(), { key: 'ArrowRight' });
    fireEvent.keyDown(search(), { key: 'ArrowDown' });
    fireEvent.keyDown(search(), { key: 'Enter' });
    expect(onHostChange).toHaveBeenCalledWith('host-2');
    expect(onPlaceChange).toHaveBeenCalledWith('folder');
  });

  /** → leaves a search's caret alone until it reaches the end. */
  it('moves the caret with → in the middle of a query rather than opening the row', () => {
    renderChip();
    const search = screen.getByRole('combobox', { name: 'sessions.new.host.search' });
    fireEvent.change(search, { target: { value: 'mac' } });
    const input = document.activeElement as HTMLInputElement;
    input.setSelectionRange(1, 1);
    fireEvent.keyDown(input, { key: 'ArrowRight' });
    expect(screen.queryByText('sessions.new.where.startIn')).toBeNull();
  });

  /**
   * Beside the hosts, the clouds: a vendor with the reader's key is picked
   * outright, as the place; one without sends the reader to connect it
   * rather than starting a session it would refuse.
   */
  it('picks a connected cloud outright, and sends a vendor with no key to connect it', () => {
    const picked = renderChip();
    openTab('clouds');
    fireEvent.click(screen.getByRole('option', { name: 'Cursor' }));
    expect(picked.onCloudChange).toHaveBeenCalledWith('cursor');
    expect(picked.onHostChange).not.toHaveBeenCalled();
    cleanup();

    const unconnected = renderChip([{ ...CLOUDS[0], connected: false }]);
    openTab('clouds');
    fireEvent.click(screen.getByRole('option', { name: 'Cursor' }));
    expect(unconnected.onConnectCloud).toHaveBeenCalled();
    expect(unconnected.onCloudChange).not.toHaveBeenCalled();
  });

  /**
   * A host's cloud is a place on it, Cursor a vendor with no host: both are
   * the place `cloud`, so going from Cursor to a host's cloud changes no
   * place, and still has to say the host takes the session back.
   */
  it('takes a host’s cloud from Cursor, though the place stays the cloud', () => {
    const { onPlaceChange } = renderChip(CLOUDS, { place: 'cloud', cloud: 'cursor' });

    openTab('hosts');
    fireEvent.click(screen.getByRole('option', { name: 'mac-studio' }));
    fireEvent.click(screen.getByRole('option', { name: /sessions.new.where.cloud.label/ }));

    expect(onPlaceChange).toHaveBeenCalledWith('cloud');
  });

  /**
   * Claude Code under Cloud opens a Start from pane of every host: the one
   * picked there comes with the place and the agent, and one that cannot
   * start it (offline, or a runner that cannot) is disabled rather than sent a
   * session it would refuse. With no host that can, the row itself is greyed
   * out.
   */
  it('starts Claude Code’s cloud from the host picked in its pane, and from none that cannot', () => {
    const picked = renderChip(CLOUDS, { place: 'worktree', cloud: null }, HOSTS[0]);
    openTab('clouds');
    fireEvent.click(screen.getByRole('option', { name: 'sessions.new.where.claudeCloud.label' }));
    expect(picked.onHostCloudChange).not.toHaveBeenCalled();

    for (const cannot of ['optimus', 'old-box']) {
      const row = screen.getByRole('option', { name: cannot });
      expect(row.getAttribute('aria-disabled')).toBe('true');
      fireEvent.click(row);
    }
    expect(picked.onHostCloudChange).not.toHaveBeenCalled();

    // The host names the account the session would run on.
    expect(screen.getByRole('option', { name: 'mac-studio' }).textContent).toContain(
      'ana@example.com',
    );
    fireEvent.click(screen.getByRole('option', { name: 'mac-studio' }));
    expect(picked.onHostCloudChange).toHaveBeenCalledWith('host-1', 'claude-code');
    expect(picked.onPlaceChange).not.toHaveBeenCalled();
    cleanup();

    const none = renderChip(CLOUDS, { place: 'worktree', cloud: null }, null);
    openTab('clouds');
    const row = screen.getByRole('option', { name: 'sessions.new.where.claudeCloud.label' });
    expect(row.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(row);
    expect(none.onHostCloudChange).not.toHaveBeenCalled();
  });

  /**
   * Codex's cloud is its own row beside Claude Code's: its pick names Codex,
   * so the session starts in Codex cloud and not with `claude --cloud`.
   * With no host whose runner takes it, it is greyed out on its own while
   * Claude Code's stays open.
   */
  it('starts Codex’s cloud from its own row, and greys it out alone when no host can', () => {
    const picked = renderChip(CLOUDS, { place: 'worktree', cloud: null }, HOSTS[0], HOSTS[2]);
    openTab('clouds');
    fireEvent.click(screen.getByRole('option', { name: 'sessions.new.where.codexCloud.label' }));
    fireEvent.click(screen.getByRole('option', { name: 'mac-studio' }));
    expect(picked.onHostCloudChange).toHaveBeenCalledWith('host-1', 'codex');
    cleanup();

    renderChip(CLOUDS, { place: 'worktree', cloud: null }, HOSTS[0], null);
    openTab('clouds');
    expect(
      screen
        .getByRole('option', { name: 'sessions.new.where.codexCloud.label' })
        .getAttribute('aria-disabled'),
    ).toBe('true');
    expect(
      screen
        .getByRole('option', { name: 'sessions.new.where.claudeCloud.label' })
        .getAttribute('aria-disabled'),
    ).not.toBe('true');
  });

  // Codex's cloud runs in one of the account's environments, as the frame
  // drills into a cloud account: the host picked opens its Environments pane,
  // which the caller draws, and the chip stays open on it.
  it('opens the Environments pane for the host Codex’s cloud starts from', () => {
    const environments = vi.fn(({ hostId }: { hostId: string }) => (
      <div role="listbox" aria-label="environments">
        {hostId}
      </div>
    ));
    const picked = renderChip(CLOUDS, { place: 'worktree', cloud: null }, HOSTS[0], HOSTS[2], {
      environments,
    });
    openTab('clouds');
    fireEvent.click(screen.getByRole('option', { name: 'sessions.new.where.codexCloud.label' }));
    fireEvent.click(screen.getByRole('option', { name: 'mac-studio' }));

    expect(picked.onHostCloudChange).toHaveBeenCalledWith('host-1', 'codex');
    expect(screen.getByRole('listbox', { name: 'environments' }).textContent).toBe('host-1');
  });

  /**
   * The Environments pane's search can be an environment id to use as typed.
   * Enter there is the pane's own, never the first row's: a regression lit
   * Default as the id was typed, and Enter chose it in place of the id.
   */
  it('lights no environment as an id is typed, so Enter never trades it for Default', () => {
    const useDefault = vi.fn();
    const environments = () => (
      <ChipSelectList aria-label="environments">
        <ChipSelectItem onClick={useDefault}>Default</ChipSelectItem>
      </ChipSelectList>
    );
    renderChip(CLOUDS, { place: 'worktree', cloud: null }, HOSTS[0], HOSTS[2], { environments });
    openTab('clouds');
    fireEvent.click(screen.getByRole('option', { name: 'sessions.new.where.codexCloud.label' }));
    fireEvent.click(screen.getByRole('option', { name: 'mac-studio' }));

    const search = screen.getByRole('combobox');
    fireEvent.change(search, { target: { value: 'asenvcfg_123' } });
    fireEvent.keyDown(search, { key: 'Enter' });
    expect(useDefault).not.toHaveBeenCalled();
  });

  it('names the Codex environment picked on the host', () => {
    renderChip(CLOUDS, { place: 'cloud', cloud: null, cloudAgent: 'codex' }, HOSTS[0], HOSTS[0], {
      environment: 'Oppenheimer web',
    });
    expect(screen.getByRole('button', { name: 'sessions.new.host.label' }).textContent).toContain(
      'Oppenheimer web · mac-studio',
    );
  });

  /** The chip names whose cloud the place is, so a Codex task never reads as Claude Code's. */
  it('names the place for the agent whose cloud it is', () => {
    renderChip(CLOUDS, { place: 'cloud', cloud: null, cloudAgent: 'codex' });
    expect(screen.getByRole('button', { name: 'sessions.new.host.label' }).textContent).toContain(
      'sessions.new.where.codexCloud.place',
    );
    expect(
      screen.getByRole('option', { name: 'sessions.new.where.codexCloud.label' }),
    ).toHaveProperty('ariaSelected', 'true');
  });

  it('takes Claude Code’s cloud back from Cursor, though the place stays the cloud', () => {
    const { onHostCloudChange } = renderChip(CLOUDS, { place: 'cloud', cloud: 'cursor' });

    fireEvent.click(screen.getByRole('option', { name: 'sessions.new.where.claudeCloud.label' }));
    fireEvent.click(screen.getByRole('option', { name: 'mac-studio' }));

    expect(onHostCloudChange).toHaveBeenCalledWith('host-1', 'claude-code');
  });

  /**
   * The hosts and the clouds are a tab each, and the chip opens on the tab of
   * what is picked: a session already at Cursor opens on Cloud, so the arrows
   * walk the clouds and not hosts the reader is not looking at.
   */
  it('opens on the tab of the pick, and the arrows walk that tab only', () => {
    const { onCloudChange } = renderChip(CLOUDS, { place: 'cloud', cloud: 'cursor' });
    const search = screen.getByRole('combobox', { name: 'sessions.new.where.searchClouds' });
    expect(screen.queryByRole('option', { name: 'mac-studio' })).toBeNull();

    // Past Claude Code's cloud and Codex's, to Cursor.
    fireEvent.keyDown(search, { key: 'ArrowDown' });
    fireEvent.keyDown(search, { key: 'ArrowDown' });
    fireEvent.keyDown(search, { key: 'Enter' });

    expect(onCloudChange).toHaveBeenCalledWith('cursor');
  });

  /**
   * Only the hosts wait on their read: the Cloud tab lists the vendors while
   * the hosts load, and holds back only the hosts' clouds, which need a host.
   */
  it('lists the vendors on Cloud while the hosts load', () => {
    render(
      <PlaceSelect
        hosts={[]}
        hostId={null}
        place="worktree"
        cloudAgent={null}
        hostClouds={[
          { agent: 'claude-code', host: null, startFrom: [] },
          { agent: 'codex', host: null, startFrom: [] },
        ]}
        clouds={CLOUDS}
        cloud={null}
        onHostChange={vi.fn()}
        onPlaceChange={vi.fn()}
        onHostCloudChange={vi.fn()}
        onCloudChange={vi.fn()}
        onConnectCloud={vi.fn()}
        onAddHost={vi.fn()}
        loading
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'sessions.new.host.label' }));
    expect(screen.getByText('sessions.new.host.loading')).toBeTruthy();

    openTab('clouds');
    expect(screen.getByRole('option', { name: 'Cursor' })).toBeTruthy();
    expect(
      screen.queryByRole('option', { name: 'sessions.new.where.claudeCloud.label' }),
    ).toBeNull();
  });

  it('counts what each tab holds under the search', () => {
    renderChip();
    fireEvent.change(screen.getByRole('combobox', { name: 'sessions.new.host.search' }), {
      target: { value: 'o' },
    });

    expect(screen.getByRole('tab', { name: /sessions.new.where.hosts/ }).textContent).toContain(
      '3',
    );
    // Claude Code's cloud, Codex's and Cursor.
    expect(screen.getByRole('tab', { name: /sessions.new.where.clouds/ }).textContent).toContain(
      '3',
    );
  });
});
