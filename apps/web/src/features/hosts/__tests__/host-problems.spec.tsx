import type { HostFinding } from '@oppenheimer/frontend-consumer';
import { AppError } from '@oppenheimer/frontend-core/kernel';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HostProblems } from '../sections/host-problems';

const read = vi.hoisted(() => ({ current: {} as object }));

vi.mock('@oppenheimer/frontend-consumer/react', () => ({
  useHostDiagnosis: () => ({
    isFetched: false,
    isFetching: false,
    refetch: vi.fn(),
    ...read.current,
  }),
}));

const KNOWN = ['hosts.problems.title.DOCTOR_033', 'hosts.problems.fix.DOCTOR_033'];
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: {
      t: (key: string) => key,
      exists: (key: string) => KNOWN.includes(key),
      language: 'en',
      resolvedLanguage: 'en',
    },
  }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

const finding = (over: Partial<HostFinding>): HostFinding => ({
  check: 'disk',
  status: 'ok',
  code: null,
  says: '40 GiB free',
  fix: null,
  since: null,
  ...over,
});

const shown = (state: object) => {
  read.current = state;
  return render(<HostProblems hostId="h-1" />).container;
};

afterEach(cleanup);

describe('HostProblems', () => {
  // A well host with a list of what is fine buries the one that is not.
  it('draws nothing for a host that is well, or asked for the first time', () => {
    for (const data of [[finding({})], undefined])
      expect(shown({ data, error: null }).textContent).toBe('');
  });

  it('puts what stops the host before what does not yet', () => {
    shown({
      data: [
        finding({ status: 'warn', code: 'DOCTOR_015', says: 'crashed once' }),
        finding({ status: 'fail', code: 'DOCTOR_033', says: '1 GiB free' }),
      ],
      error: null,
    });
    const items = screen.getAllByRole('listitem').map((item) => item.textContent);
    expect(items[0]).toContain('1 GiB free');
    expect(items[1]).toContain('Crashed once');
  });

  // The API can be newer than an open tab, and a problem left out reads as a host that is well.
  it('shows a finding whose status it does not know, after what stops the host', () => {
    shown({
      data: [
        { ...finding({ says: 'the clock is an hour off' }), status: 'drifting' },
        finding({ status: 'fail', says: '1 GiB free' }),
      ],
      error: null,
    });
    const items = screen.getAllByRole('listitem').map((item) => item.textContent);
    expect(items).toEqual([
      expect.stringContaining('1 GiB free'),
      expect.stringContaining('The clock is an hour off'),
    ]);
  });

  // A runner newer than this console finds things it has no words for.
  it('shows a problem it does not know in the runner’s words, its command apart', () => {
    shown({
      data: [
        finding({
          status: 'fail',
          code: 'DOCTOR_999',
          says: 'the moon is full',
          fix: 'Run `wait`',
        }),
      ],
      error: null,
    });
    expect(screen.getByRole('listitem').textContent).toContain('The moon is full');
    expect(screen.getByText('wait').tagName).toBe('CODE');
  });

  // Silence means nothing was found: a check that failed must not look like it.
  it('says that a host could not be checked', () => {
    const error = new AppError({ code: 'HOSTS_012', message: 'no answer' });
    expect(shown({ data: undefined, error }).textContent).toContain('hosts.problems.checkAgain');
  });

  // Asking again drops the error of a query that never had data, and the card
  // of a sick host looked well until the answer came.
  it('keeps saying so while it asks again', () => {
    const again = shown({ data: undefined, error: null, isFetched: true, isFetching: true });
    expect(again.textContent).toContain('hosts.problems.failed');
  });

  it('says that a runner is too old to be asked', () => {
    expect(shown({ data: null, error: null }).textContent).toContain('errors.byCode.HOSTS_011');
  });
});
