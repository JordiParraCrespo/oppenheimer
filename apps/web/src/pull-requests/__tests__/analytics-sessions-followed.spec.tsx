import type { PullRequestAnalytics } from '@oppenheimer/frontend-consumer';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AnalyticsSessionsFollowed } from '../screens/pull-request-analytics/analytics-panels/analytics-sessions-followed';

/**
 * A share or a duration over nothing is unmeasured, not zero: a period no
 * session followed a pull request in reads "Nothing followed", not "0%
 * merged", and a review still running is "Still open", not a time that grows
 * with the clock. Drawing 0% there (the regression) tells the reader their
 * agents' pull requests never merge.
 */

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children }: { children?: React.ReactNode }) => <a href="/pulls">{children}</a>,
}));

afterEach(cleanup);

const data = (
  over: Partial<Pick<PullRequestAnalytics, 'agentFunnel' | 'reviewSessions'>> = {},
): Pick<PullRequestAnalytics, 'agentFunnel' | 'reviewSessions' | 'complete'> => ({
  complete: true,
  agentFunnel: { followed: 0, merged: 0, closed: 0, notClosed: 0, mergedShare: null },
  reviewSessions: {
    started: 0,
    finished: 0,
    open: 0,
    medianHours: null,
    p75Hours: null,
    latest: [],
  },
  ...over,
});

describe('AnalyticsSessionsFollowed', () => {
  it('draws a merged share over no followed pull request as unmeasured, not 0%', () => {
    render(<AnalyticsSessionsFollowed data={data()} />);
    expect(screen.queryByText('0%')).toBeNull();
    expect(screen.getByText('pullRequests.analytics.funnel.mergedUnmeasured')).toBeTruthy();
    expect(screen.getByText('pullRequests.analytics.reviews.noneToMeasure')).toBeTruthy();
  });

  it('lists a review still running as open, beside a finished one’s time', () => {
    const review = {
      installationId: 'installation-1',
      githubRepoId: 1,
      number: 7,
      repository: 'acme/web',
      createdAt: '2026-12-04T10:00:00Z',
    };
    render(
      <AnalyticsSessionsFollowed
        data={data({
          reviewSessions: {
            started: 2,
            finished: 1,
            open: 1,
            medianHours: 2,
            p75Hours: 2,
            latest: [
              { ...review, sessionId: 'a', title: 'Fix the parser', hours: null },
              { ...review, sessionId: 'b', number: 8, title: 'Add a cache', hours: 2 },
            ],
          },
        })}
      />,
    );
    expect(screen.getByText('pullRequests.analytics.reviews.open')).toBeTruthy();
    expect(screen.getAllByText('2h 00m').length).toBeGreaterThan(0);
    // Every review started is listed: nothing more to say.
    expect(screen.queryByText('pullRequests.analytics.reviews.more')).toBeNull();
  });

  it('says how many review sessions the newest ones listed leave out', () => {
    // The panel lists the newest few; the period held more. Saying nothing
    // (or that the count was capped) drew the list as the whole period.
    render(
      <AnalyticsSessionsFollowed
        data={data({
          reviewSessions: {
            started: 640,
            finished: 640,
            open: 0,
            medianHours: 1,
            p75Hours: 2,
            latest: [
              {
                installationId: 'installation-1',
                githubRepoId: 1,
                number: 7,
                repository: 'acme/web',
                createdAt: '2026-12-04T10:00:00Z',
                sessionId: 'a',
                title: 'Fix the parser',
                hours: 1,
              },
            ],
          },
        })}
      />,
    );
    expect(screen.getByText('pullRequests.analytics.reviews.more')).toBeTruthy();
  });
});
