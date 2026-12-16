import {
  Button,
  Callout,
  Disclosure,
  DisclosurePanel,
  DisclosureTrigger,
  Field,
  FieldLabel,
  Input,
  StatusDot,
  type StatusState,
} from '@oppenheimer/design-system-web';
import { Cloud } from '@oppenheimer/design-system-web/icons';
import type { TFunction } from 'i18next';
import { type FormEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { OppenheimerConnection, ReportStatus } from '@/sessions/store';
import { useConnection } from './hooks/use-connection';

/**
 * Oppenheimer's own 403, as the extension words it (`403 <title>`, alone or
 * after a session's id): the token lacks a scope. claude.ai's refusals are
 * worded apart (`claude.ai refused a reply (403)`) and never match.
 */
const OPPENHEIMER_REFUSED_TOKEN = /(^|: )403 /;

/**
 * Oppenheimer: where the statuses go. Connected, the worker reports what the
 * cloud sessions are doing after every check, and the console draws the
 * ones its workspace launched. The token is a personal API token from the
 * console's settings, with `sessions:write`. The same connection reads the
 * sessions on the person's hosts that wait on them, for the badge.
 */
export function OppenheimerSection({
  connection,
  report,
  runnerProblem,
  chatProblem,
}: {
  connection: OppenheimerConnection | undefined;
  report: ReportStatus | undefined;
  /** Why the sessions on the person's hosts could not be read, while they cannot. */
  runnerProblem: { detail: string } | undefined;
  /** Why the chats stopped reaching Oppenheimer, while they cannot. */
  chatProblem: { detail: string } | undefined;
}) {
  const { t } = useTranslation();
  const { connect, disconnect, pending, problem } = useConnection();
  const [apiUrl, setApiUrl] = useState('http://localhost:3001');
  const [token, setToken] = useState('');

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    void connect({ apiUrl, token });
  }

  const line = connection ? reportLine(t, report, new URL(connection.apiUrl).host) : null;

  return (
    <section
      aria-label={t('oppenheimer.label')}
      className="flex max-h-96 shrink-0 flex-col gap-2 overflow-y-auto border-border-subtle border-t bg-card px-4 py-3 wrap-anywhere"
    >
      {line ? (
        <>
          <div className="flex items-center gap-2">
            <StatusDot
              density="compact"
              className="min-w-0 flex-1 [&_.truncate]:whitespace-normal"
              state={line.state}
            >
              {line.text}
            </StatusDot>
            <Button size="xs" variant="ghost" onClick={() => void disconnect()}>
              {t('oppenheimer.disconnect')}
            </Button>
          </div>
          {runnerProblem ? (
            <Callout tone="warning">
              {t('oppenheimer.runnerUnread', { detail: runnerProblem.detail })}
            </Callout>
          ) : null}
          {chatProblem ? (
            <Callout tone="warning">
              {/* Oppenheimer refusing the token is the one cause the person can fix here: it lacks the chat's scope. */}
              {OPPENHEIMER_REFUSED_TOKEN.test(chatProblem.detail)
                ? t('oppenheimer.chatScope')
                : t('oppenheimer.chatUnsent', { detail: chatProblem.detail })}
            </Callout>
          ) : null}
        </>
      ) : (
        <Disclosure>
          <DisclosureTrigger>
            <span className="flex items-center gap-2">
              <Cloud className="size-4 text-primary" />
              {t('oppenheimer.connectTitle')}
            </span>
          </DisclosureTrigger>
          <DisclosurePanel className="mt-3">
            <form className="flex flex-col gap-2" onSubmit={onSubmit}>
              <p className="text-fg-muted text-xs">{t('oppenheimer.connectHint')}</p>
              <Field>
                <FieldLabel htmlFor="apiUrl">{t('oppenheimer.apiUrl')}</FieldLabel>
                <Input
                  size="sm"
                  id="apiUrl"
                  value={apiUrl}
                  onChange={(event) => setApiUrl(event.target.value)}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="token">{t('oppenheimer.token')}</FieldLabel>
                <Input
                  size="sm"
                  type="password"
                  id="token"
                  placeholder="oppenheimer_pat_…"
                  value={token}
                  onChange={(event) => setToken(event.target.value)}
                />
              </Field>
              {problem ? <Callout tone="warning">{problem}</Callout> : null}
              <Button
                size="sm"
                type="submit"
                pending={pending}
                pendingLabel={t('oppenheimer.connecting')}
                disabled={!token.trim() || !apiUrl.trim()}
              >
                {t('oppenheimer.connect')}
              </Button>
            </form>
          </DisclosurePanel>
        </Disclosure>
      )}
    </section>
  );
}

/** How the last report went, as a dot and its words: none yet, delivered, or refused. */
function reportLine(
  t: TFunction,
  report: ReportStatus | undefined,
  host: string,
): { state: StatusState; text: string } {
  if (!report) return { state: 'pending', text: t('oppenheimer.reportingTo', { host }) };
  if (!report.ok) {
    return { state: 'failed', text: t('oppenheimer.notReporting', { detail: report.detail }) };
  }
  return { state: 'running', text: t('oppenheimer.launched', { host, count: report.matched }) };
}
