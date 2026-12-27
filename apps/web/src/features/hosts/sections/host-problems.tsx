import { Button, HostCardProblems } from '@oppenheimer/design-system-web';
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
 * Nothing for a host that is well, one still being asked, or one whose runner
 * is too old to say. A check that failed says so, so that silence always means
 * nothing was found. A problem this release knows is worded by its code; a
 * newer runner's is shown in the runner's own words, as is what it saw.
 *
 * It holds the read, not the row, so an answer redraws no card.
 */
export function HostProblems({ hostId }: { hostId: string }) {
  const { t, i18n } = useTranslation();
  const resolveError = useErrorMessage();
  const { data, error, isFetching, refetch } = useHostDiagnosis(hostId);

  const problems = problemsOf(data ?? []);
  if (!error && problems.length === 0) return null;

  const worded = (part: 'title' | 'fix', code: string | null) => {
    const key = `hosts.problems.${part}.${code}`;
    return code && i18n.exists(key) ? (i18n.t(key as never) as string) : null;
  };

  return (
    <HostCardProblems
      problems={problems.map((finding, index) => {
        const title = worded('title', finding.code);
        const fix = worded('fix', finding.code) ?? finding.fix;
        const severity = finding.status === 'fail' ? 'fail' : 'warn';
        const { since } = finding;
        return {
          key: `${finding.code}-${index}`,
          severity,
          severityLabel: t(`hosts.problems.severity.${severity}`),
          title: title ?? asSentence(finding.says),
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
          fix: fix ? <HostProblemFix fix={fix} /> : null,
        };
      })}
      note={error ? resolveError(error, t('hosts.problems.failed')).message : undefined}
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
