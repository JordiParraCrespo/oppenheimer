import { Button, HostCardProblems } from '@oppenheimer/design-system-web';
import type { HostFinding } from '@oppenheimer/frontend-consumer';
import { useHostDiagnosis } from '@oppenheimer/frontend-consumer/react';
import { useErrorMessage } from '@oppenheimer/frontend-core/react';
import { RelativeTime } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { HostProblemFix } from '../components/host-problem-fix';
import { asSentence, problemsOf } from '../lib/host-problems';

/**
 * What an online host's runner finds wrong with it, on its card: the checks of
 * `runner doctor`, asked when the card comes up and again with Check again.
 *
 * Nothing for a host that is well or one asked for the first time. A check that
 * failed, and a runner too old to be asked, say so, so that silence means
 * nothing was found. A problem this release knows is worded by its code; a
 * newer runner's is shown in the runner's own words, as is what it saw.
 *
 * It holds the read, not the row, so an answer redraws no card.
 */
export function HostProblems({ hostId }: { hostId: string }) {
  const { t, i18n } = useTranslation();
  const resolveError = useErrorMessage();
  const { data, error, isFetched, isFetching, refetch } = useHostDiagnosis(hostId);

  const problems = problemsOf(data ?? []);
  const noteOf = () => {
    if (error) return resolveError(error, t('hosts.problems.failed')).message;
    // Asking again forgets the error of a check that never had an answer.
    if (data === undefined && isFetched) return t('hosts.problems.failed');
    if (data === null) return t('errors.byCode.HOSTS_011');
    return undefined;
  };
  const note = noteOf();
  if (!note && problems.length === 0) return null;

  const worded = (part: 'title' | 'fix', code: string | null) => {
    const key = `hosts.problems.${part}.${code}`;
    return code && i18n.exists(key) ? (i18n.t(key as never) as string) : null;
  };
  const fixOf = (finding: HostFinding) => {
    const known = worded('fix', finding.code);
    if (known) return <HostProblemFix fix={known} />;
    if (!finding.fix) return null;
    return (
      <span lang="en">
        <HostProblemFix fix={finding.fix} />
      </span>
    );
  };

  return (
    <HostCardProblems
      problems={problems.map((finding, index) => {
        const title = worded('title', finding.code);
        const severity = finding.status === 'fail' ? 'fail' : 'warn';
        const { since } = finding;
        return {
          key: `${finding.code}-${index}`,
          severity,
          severityLabel: t(`hosts.problems.severity.${severity}`),
          title: title ?? <span lang="en">{asSentence(finding.says)}</span>,
          detail: (
            <>
              {title ? <span lang="en">{asSentence(finding.says)}</span> : null}
              {since ? (
                <RelativeTime date={since}>
                  {(when) => (when && title ? ` · ${when}` : when)}
                </RelativeTime>
              ) : null}
            </>
          ),
          fix: fixOf(finding),
        };
      })}
      note={note}
      action={
        <Button
          variant="secondary"
          size="sm"
          pending={isFetching}
          pendingLabel={t('hosts.problems.checking')}
          onClick={() => void refetch()}
        >
          {t('hosts.problems.checkAgain')}
        </Button>
      }
    />
  );
}
