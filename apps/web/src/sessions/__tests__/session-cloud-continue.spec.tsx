import { HostEntity } from '@oppenheimer/frontend-consumer';
import { sessionCheckout, sessionEntity } from '@oppenheimer/frontend-consumer/testing';
import type { OppenheimerApp } from '@oppenheimer/frontend-core';
import { OppenheimerProvider } from '@oppenheimer/frontend-core/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SessionCloudContinue } from '../session-pane/session-cloud-summary/session-cloud-continue';

/**
 * Continue on a host says where its hosts read stands, and sends the session
 * to the host its chip names and no other. What breaks this: a first read
 * that failed drawn as a Continue that is off with no reason and no way to
 * try again, a failed refresh taking the hosts already read with it, or a
 * picked host that went offline still getting the session, which only queues
 * there. The reads and the create run through the real queries; only the
 * repositories under them are given.
 */

const navigate = vi.hoisted(() => vi.fn());
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => navigate }));
vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key }),
}));

const findAll = vi.fn<() => Promise<HostEntity[]>>();
const create = vi.fn<(input: { hostId: string }, idempotencyKey: string) => Promise<unknown>>();
const app = {
  container: { get: () => ({ findAll, create }) },
} as unknown as OppenheimerApp;

const session = sessionEntity({
  place: 'cloud',
  cloud: null,
  cloudSessionId: 'session_014a8EH8DJs95X1iK8ZH9Y82',
  hostId: 'studio',
  checkouts: [sessionCheckout({ githubRepoId: '42' })],
});

const host = (id: string, online = true) =>
  new HostEntity(id, id, online, null, null, null, null, null, new Date('2026-01-01T09:00:00Z'));

/** A request the API answered with a 500: with no status it reads as unreachable instead. */
const refused = () => Object.assign(new Error('down'), { status: 500 });

let queryClient: QueryClient;

function draw() {
  render(
    <QueryClientProvider client={queryClient}>
      <OppenheimerProvider app={app}>
        <SessionCloudContinue session={session} />
      </OppenheimerProvider>
    </QueryClientProvider>,
  );
}

const refresh = () => act(() => queryClient.refetchQueries());
const chip = () => screen.getByRole('button', { name: 'sessions.cloud.continue.host' });
const go = () =>
  screen.getByRole<HTMLButtonElement>('button', { name: 'sessions.cloud.continue.start' });

async function pick(name: string) {
  fireEvent.click(chip());
  fireEvent.click(await screen.findByRole('option', { name: new RegExp(name) }));
}

beforeEach(() => {
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  create.mockResolvedValue(sessionEntity({ id: 'made' }));
});

afterEach(() => {
  cleanup();
  queryClient.clear();
  vi.resetAllMocks();
});

describe('SessionCloudContinue', () => {
  it('says the hosts are loading until the first read lands', async () => {
    let land: (hosts: HostEntity[]) => void = () => undefined;
    findAll.mockReturnValue(new Promise((resolve) => (land = resolve)));
    draw();

    expect(chip().textContent).toBe('sessions.new.host.loading');
    expect(go().disabled).toBe(true);
    expect(screen.queryByText('sessions.cloud.continue.noHost')).toBeNull();

    land([host('studio')]);
    await waitFor(() => expect(chip().textContent).toBe('studio'));
    expect(go().disabled).toBe(false);
  });

  it('says a first read failed, and continues once Try again answers', async () => {
    findAll.mockRejectedValueOnce(refused()).mockResolvedValueOnce([host('studio')]);
    draw();

    expect((await screen.findByRole('alert')).textContent).toContain('sessions.new.host.failed');
    expect(go().disabled).toBe(true);
    expect(screen.queryByText('sessions.cloud.continue.noHost')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'common.retry' }));
    await waitFor(() => expect(go().disabled).toBe(false));
    expect(screen.queryByRole('alert')).toBeNull();

    fireEvent.click(go());
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    expect(create.mock.calls[0]?.[0].hostId).toBe('studio');
  });

  it.each([
    ['no hosts', []],
    ['only offline hosts', [host('studio', false)]],
  ])('says no host is online when the read answers %s', async (_, hosts) => {
    findAll.mockResolvedValue(hosts);
    draw();

    expect(await screen.findByText('sessions.cloud.continue.noHost')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(go().disabled).toBe(true);
  });

  it('keeps the hosts it has when a refresh fails, and says so', async () => {
    findAll.mockResolvedValueOnce([host('studio'), host('laptop')]).mockRejectedValue(refused());
    draw();
    await waitFor(() => expect(go().disabled).toBe(false));
    await refresh();

    expect((await screen.findByRole('alert')).textContent).toContain('sessions.new.host.failed');
    await pick('laptop');
    fireEvent.click(go());
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    expect(create.mock.calls[0]?.[0].hostId).toBe('laptop');
  });

  it('holds a picked host that went offline, says so, and sends nothing until another is picked', async () => {
    findAll
      .mockResolvedValueOnce([host('studio'), host('laptop')])
      .mockResolvedValue([host('studio'), host('laptop', false)]);
    draw();
    await waitFor(() => expect(go().disabled).toBe(false));
    await pick('laptop');

    await refresh();
    expect(await screen.findByText('sessions.cloud.continue.pickedOffline')).toBeTruthy();
    expect(chip().textContent).toBe('laptop');
    expect(go().disabled).toBe(true);
    fireEvent.click(go());
    expect(create).not.toHaveBeenCalled();

    await pick('studio');
    expect(screen.queryByText('sessions.cloud.continue.pickedOffline')).toBeNull();
    fireEvent.click(go());
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    expect(create.mock.calls[0]?.[0].hostId).toBe('studio');
  });

  it('holds the host of a press whose answer was lost when that host goes offline', async () => {
    findAll
      .mockResolvedValueOnce([host('studio'), host('laptop')])
      .mockResolvedValueOnce([host('studio', false), host('laptop')])
      .mockResolvedValue([host('studio'), host('laptop')]);
    create.mockRejectedValue(refused());
    draw();
    await waitFor(() => expect(go().disabled).toBe(false));
    fireEvent.click(go());
    await screen.findByText('sessions.cloud.continue.failed');

    await refresh();
    await waitFor(() => expect(go().disabled).toBe(true));
    expect(chip().textContent).toBe('studio');

    await refresh();
    await waitFor(() => expect(go().disabled).toBe(false));
    fireEvent.click(go());
    await waitFor(() => expect(create).toHaveBeenCalledTimes(2));
    expect(create.mock.calls[1]?.[1]).toBe(create.mock.calls[0]?.[1]);
  });

  it('sends nothing when the picked host went offline and no other is online', async () => {
    findAll
      .mockResolvedValueOnce([host('studio'), host('laptop')])
      .mockResolvedValue([host('studio', false), host('laptop', false)]);
    draw();
    await waitFor(() => expect(go().disabled).toBe(false));
    await pick('laptop');

    await refresh();
    expect(await screen.findByText('sessions.cloud.continue.noHost')).toBeTruthy();
    expect(go().disabled).toBe(true);
    fireEvent.click(go());
    expect(create).not.toHaveBeenCalled();
  });

  it("keeps one host's key across a failed press, and takes a new one for another host", async () => {
    findAll.mockResolvedValue([host('studio'), host('laptop')]);
    create.mockRejectedValue(refused());
    draw();
    await waitFor(() => expect(go().disabled).toBe(false));

    fireEvent.click(go());
    await screen.findByText('sessions.cloud.continue.failed');
    await waitFor(() => expect(go().disabled).toBe(false));
    fireEvent.click(go());
    await waitFor(() => expect(create).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(go().disabled).toBe(false));
    await pick('laptop');
    fireEvent.click(go());
    await waitFor(() => expect(create).toHaveBeenCalledTimes(3));

    const [first, second, third] = create.mock.calls.map(([, key]) => key);
    expect(second).toBe(first);
    expect(third).not.toBe(first);
  });
});
