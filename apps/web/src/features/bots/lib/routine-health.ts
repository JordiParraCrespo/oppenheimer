import type { StatusState } from '@oppenheimer/design-system-web';
import type { BotRoutineRun, GmailConnectionEntity } from '@oppenheimer/frontend-consumer';
import type { TFunction } from 'i18next';

/**
 * One recent run as its card's history reads it: a dot for whether it ran and
 * how, its words, and the notice beside it as words of their own. A quiet run
 * says it ran and found nothing to tell; a skip says why; a refused notice is
 * never drawn as sent, and turns the dot red.
 */
export function routineRunLine(
  run: BotRoutineRun,
  t: TFunction,
): { state: StatusState; text: string; notice: string | null } {
  const notice = run.notice ? t(`bots.settings.routines.notice.${run.notice}`) : null;
  switch (run.status) {
    case 'skipped':
      return {
        state: 'idle',
        text: run.skipReason
          ? t(`automations.skipReason.${run.skipReason}`)
          : t('automations.runStatus.skipped'),
        notice,
      };
    case 'completed':
      // A quiet turn that notified did tell you something: it reads as notified, not quiet.
      if (run.report === 'quiet' && run.notice === 'sent') {
        return {
          state: 'completed',
          text: t('bots.settings.routines.outcome.notified'),
          notice: null,
        };
      }
      return {
        state: run.notice === 'failed' ? 'failed' : 'completed',
        text: t(`bots.settings.routines.outcome.${run.report ?? 'completed'}`),
        notice,
      };
    case 'expired':
    case 'failed':
      return { state: 'failed', text: t(`bots.settings.routines.outcome.${run.status}`), notice };
    case 'cancelled':
      return { state: 'idle', text: t('bots.settings.routines.outcome.cancelled'), notice };
    case 'queued':
      return { state: 'queued', text: t('bots.settings.routines.outcome.queued'), notice };
    case 'running':
      return { state: 'running', text: t('bots.settings.routines.outcome.running'), notice };
  }
}

/**
 * How one Gmail account a routine waits on is doing, apart from the runs: a
 * dot and the words. An account no longer among the reader's is `missing`, so
 * a routine watching a removed account never reads as one where nothing
 * arrived; a disconnected, failing or reset one says so with when.
 */
export function gmailWatchLine(
  connection: GmailConnectionEntity | undefined,
  moment: (at: Date) => string,
  t: TFunction,
): { state: StatusState; account: string | null; text: string } {
  if (!connection) {
    return { state: 'blocked', account: null, text: t('bots.settings.routines.health.missing') };
  }
  const { watch } = connection;
  const account = connection.label || connection.accountEmail;
  const when = (at: Date | null) => (at ? moment(at) : '');
  switch (watch.state) {
    case 'disconnected':
      return { state: 'blocked', account, text: t('bots.settings.routines.health.disconnected') };
    case 'failing':
      return {
        state: 'blocked',
        account,
        text: t(`bots.settings.routines.health.failing.${watch.failure ?? 'unavailable'}`, {
          when: when(watch.failedAt),
        }),
      };
    case 'history_reset':
      return {
        state: 'waiting',
        account,
        text: t('bots.settings.routines.health.historyReset', {
          when: when(watch.checkedAt),
          reset: when(watch.historyResetAt),
        }),
      };
    case 'unchecked':
      return { state: 'pending', account, text: t('bots.settings.routines.health.unchecked') };
    case 'ok':
      return {
        state: 'passing',
        account,
        text: t('bots.settings.routines.health.ok', { when: when(watch.checkedAt) }),
      };
  }
}
