import type { InboxItem } from '@oppenheimer/frontend-consumer';
import type { InboxCopy } from '../../../../lib/inbox-copy';
import { inboxCardKey } from '../lib/inbox-card-key';
import { InboxApprovalCard } from './inbox-approval-card/inbox-approval-card';
import { InboxBotNoticeCard } from './inbox-bot-notice-card';
import { InboxGmailCard } from './inbox-gmail-card';
import { InboxNoticeCard } from './inbox-notice-card';
import { InboxPullCard } from './inbox-pull-card';
import { InboxReportCard } from './inbox-report-card/inbox-report-card';
import { InboxRunCard } from './inbox-run-card';
import { InboxSessionCard } from './inbox-session-card/inbox-session-card';
import { InboxTaskCard } from './inbox-task-card';
import { InboxUnattendedCard } from './inbox-unattended-card/inbox-unattended-card';
import { InboxWhatsappCard } from './inbox-whatsapp-card';

/**
 * The item in the reading pane as its kind's message, keyed as the deck is
 * (`inboxCardKey`): the next one rises in fresh with its own answer state.
 */
export function InboxItemMessage({
  item,
  copy,
  from,
  age,
}: {
  item: InboxItem;
  copy: InboxCopy;
  from: string;
  age: string;
}) {
  switch (item.kind) {
    case 'approval':
      return <InboxApprovalCard key={item.key} item={item} copy={copy} from={from} age={age} />;
    case 'pull':
      return <InboxPullCard key={item.key} item={item} copy={copy} from={from} age={age} />;
    case 'notice':
      return <InboxNoticeCard key={item.key} item={item} copy={copy} from={from} age={age} />;
    case 'botNotice':
      return (
        <InboxBotNoticeCard
          key={inboxCardKey(item)}
          item={item}
          copy={copy}
          from={from}
          age={age}
        />
      );
    case 'unattended':
      return (
        <InboxUnattendedCard
          key={inboxCardKey(item)}
          item={item}
          copy={copy}
          from={from}
          age={age}
        />
      );
    case 'run':
      return <InboxRunCard key={item.key} item={item} copy={copy} from={from} age={age} />;
    case 'report':
      return <InboxReportCard key={item.key} item={item} copy={copy} from={from} age={age} />;
    case 'task':
      return <InboxTaskCard key={item.key} item={item} copy={copy} from={from} age={age} />;
    case 'whatsapp':
      return <InboxWhatsappCard key={item.key} item={item} copy={copy} from={from} age={age} />;
    case 'gmail':
      return <InboxGmailCard key={item.key} item={item} copy={copy} from={from} age={age} />;
    case 'session':
      return (
        <InboxSessionCard key={inboxCardKey(item)} item={item} copy={copy} from={from} age={age} />
      );
  }
}
