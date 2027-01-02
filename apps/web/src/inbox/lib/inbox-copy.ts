import type { InboxItem } from '@oppenheimer/frontend-consumer';
import { readableDetail } from '@oppenheimer/frontend-web';
import type { TFunction } from 'i18next';

/** What a row and the message say about an item, in the reader's language. */
export interface InboxCopy {
  /** Who it is from: the session, the bot, the pull request's author, the automation, a report's sender, an agent, a number's or an account's name. */
  sender: string;
  /** The row's subject. */
  short: string;
  /** Where it comes from, without its projects or its sender. */
  source: string;
  /** The card's question; on an approval, the quiet line that says who wants to run what. */
  title: string;
  /** The card's sentence under it; on an approval, the question itself. */
  body: string;
}

function sessionCopy(item: Extract<InboxItem, { kind: 'session' }>, t: TFunction): InboxCopy {
  const { session } = item;
  const name = session.name;
  const source = session.scopeLabel ?? t('inbox.from.session');
  if (session.lifecycle === 'failed') {
    return {
      sender: name,
      short: t('inbox.session.failedShort', { name }),
      source,
      title: t('inbox.session.failedTitle', { name }),
      body: t('inbox.session.failedBody'),
    };
  }
  if (session.lifecycle === 'starting') {
    return {
      sender: name,
      short: t('inbox.session.startingShort', { name }),
      source,
      title: t('inbox.session.startingTitle', { name }),
      body: t('inbox.session.startingBody'),
    };
  }
  const { decision } = session;
  if (decision?.kind === 'permission') {
    return {
      sender: name,
      short: t('inbox.session.blockedShort', { name }),
      source,
      title: decision.title,
      body: t('inbox.session.permissionBody'),
    };
  }
  if (decision?.kind === 'question') {
    return {
      sender: name,
      short: t('inbox.session.blockedShort', { name }),
      source,
      title: t('inbox.session.questionTitle', { name, count: decision.questions.length }),
      body: t('inbox.session.questionBody'),
    };
  }
  return {
    sender: name,
    short: t('inbox.session.blockedShort', { name }),
    source,
    title: t('inbox.session.blockedTitle', { name }),
    body: t('inbox.session.blockedBody'),
  };
}

/**
 * Whether a failed run can be answered from its card (Open, Run again): not
 * when its automation was deleted, nor for a run with no agent, which no
 * session automation makes.
 */
export function isAnswerableRun(run: Extract<InboxItem, { kind: 'run' }>['run']): boolean {
  return !run.automationDeleted && run.agent !== null;
}

/** The row's and the card's words for one item. Data (names, titles) is the source's own. */
export function inboxCopy(item: InboxItem, t: TFunction): InboxCopy {
  switch (item.kind) {
    case 'session':
      return sessionCopy(item, t);
    case 'unattended': {
      const name = item.session.name;
      const count = item.unattended.afterMinutes;
      return {
        sender: name,
        short: t('inbox.unattended.short', { name }),
        source: item.session.scopeLabel ?? t('inbox.from.session'),
        title: t('inbox.unattended.title', { name, count }),
        body: t('inbox.unattended.body', { count }),
      };
    }
    case 'notice': {
      const { session, notice } = item;
      const name = session.name;
      const title = t('inbox.notice.title', { name });
      return {
        sender: name,
        short: title,
        source: session.scopeLabel ?? t('inbox.from.session'),
        title,
        body: notice.text,
      };
    }
    case 'botNotice': {
      const { notice } = item;
      const title = t('inbox.botNotice.title', { bot: notice.botName });
      return {
        sender: notice.botName,
        short: title,
        source: t('inbox.from.botNotice'),
        title,
        body: notice.text,
      };
    }
    case 'approval': {
      const { approval } = item;
      const values = { bot: approval.botName, tool: approval.tool };
      return {
        sender: approval.botName,
        short: t('inbox.approval.short', values),
        source: t('inbox.from.approval'),
        title: t('inbox.approval.title', values),
        body: approval.summary,
      };
    }
    case 'pull': {
      const { pull } = item;
      const values = { number: pull.number, title: pull.title, author: pull.author };
      const ready = item.reason === 'ready';
      return {
        sender: pull.author,
        short: t(ready ? 'inbox.pull.readyShort' : 'inbox.pull.requestedShort', values),
        source: pull.repository,
        title: t(ready ? 'inbox.pull.readyTitle' : 'inbox.pull.requestedTitle', values),
        body: t(ready ? 'inbox.pull.readyBody' : 'inbox.pull.requestedBody', values),
      };
    }
    case 'run': {
      const { run } = item;
      const values = { name: run.automationName };
      return {
        sender: run.automationName,
        short: t('inbox.run.short', values),
        source: t('inbox.from.run'),
        title: t('inbox.run.title', values),
        // The host's words, without the escapes of the terminal they were read
        // from: Claude Code writes a cursor move for every space.
        body:
          readableDetail(run.turn?.failureDetail ?? '') ??
          t(isAnswerableRun(run) ? 'inbox.run.body' : 'inbox.run.plainBody'),
      };
    }
    case 'task': {
      const { task } = item;
      return {
        sender: t('inbox.task.sender'),
        short: t('inbox.task.short', { title: task.title }),
        source: t('inbox.from.task'),
        title: task.title,
        body: task.notes.trim() || t('inbox.task.body'),
      };
    }
    case 'whatsapp': {
      const { label, hostOnline } = item.account;
      const title = t('inbox.whatsapp.title', { name: label });
      return {
        sender: label,
        short: title,
        source: t('inbox.from.whatsapp'),
        title,
        body: t(hostOnline ? 'inbox.whatsapp.body' : 'inbox.whatsapp.bodyHostOffline'),
      };
    }
    case 'gmail': {
      const { label } = item.connection;
      const title = t('inbox.gmail.title', { name: label });
      return {
        sender: label,
        short: title,
        source: t('inbox.from.gmail'),
        title,
        body: t('inbox.gmail.body'),
      };
    }
    case 'report': {
      const { report } = item;
      return {
        sender: report.source || t('inbox.report.sender'),
        short: report.title,
        source: t('inbox.from.report'),
        title: report.title,
        body: report.body,
      };
    }
  }
}

/**
 * Whether the list's words find an item: in its sender, subject, body or
 * source, as the frame's search reads a row. Case is ignored.
 */
export function matchesQuery(copy: InboxCopy, query: string): boolean {
  const words = query.trim().toLowerCase();
  if (!words) return true;
  return [copy.sender, copy.short, copy.body, copy.source].join(' ').toLowerCase().includes(words);
}

/** "XRP Mobile · acme/app": the item's projects, then its source, as the message writes it after its sender. */
export function inboxFrom(
  item: InboxItem,
  source: string,
  projectName: (id: string) => string | undefined,
): string {
  const names = item.projectIds.flatMap((id) => projectName(id) ?? []);
  return [...names, source].join(' · ');
}
