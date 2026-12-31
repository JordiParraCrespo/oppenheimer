import { ApprovalCommand } from '@oppenheimer/design-system-web';
import type { InboxItem } from '@oppenheimer/frontend-consumer';
import { ChatMailMessage, ChatMailSendNote } from '@oppenheimer/frontend-web';
import { formatApprovalInput } from './lib/approval-input';

/**
 * What the bot asks to run: a send card's message as it will go, else the
 * call's input in mono, as the session card shows a command; nothing for a
 * call with no input.
 */
export function InboxApprovalRequest({
  approval,
}: {
  approval: Extract<InboxItem, { kind: 'approval' }>['approval'];
}) {
  if (approval.mail) {
    return (
      <ChatMailMessage mail={approval.mail}>
        <ChatMailSendNote mail={approval.mail} />
      </ChatMailMessage>
    );
  }
  const call = formatApprovalInput(approval.input);
  return call ? <ApprovalCommand className="-mx-2.5 px-2.5">{call}</ApprovalCommand> : null;
}
