import { TraceCommand } from '@oppenheimer/design-system-web';
import {
  type ChatToolCall,
  commandPurposeOf,
  mcpServerLabel,
  pageAddress,
  pathParts,
} from '@oppenheimer/frontend-consumer';
import { wordsNameTarget } from '../../../lib/chat-call-words';
import { insideTree } from '../../../lib/short-paths';

const FILE_KINDS = new Set(['read', 'edit', 'write']);

/**
 * What a call acted on, as the eye reads it: a command in mono, quiet when
 * the agent's own words for it lead the line; a file by its name with its
 * folder after it in subtle ink, so a long path never loses the name to the
 * truncation; a page by its address; a connected app by its name when the call says nothing
 * of its own; anything else as it came. Nothing when
 * the call's words say it already.
 */
export function ChatToolTarget({ call }: { call: ChatToolCall }) {
  const target = call.target ?? call.description ?? mcpServerLabel(call.name);
  if (!target || wordsNameTarget(call)) return null;
  if (call.kind === 'command') {
    return <TraceCommand quiet={commandPurposeOf(call) !== null}>{target}</TraceCommand>;
  }
  if (FILE_KINDS.has(call.kind) && call.target) {
    const { name, folder } = pathParts(insideTree(call.target));
    return (
      <span title={call.target}>
        {name}
        {folder ? <span className="ml-1.5 text-fg-subtle">{folder}</span> : null}
      </span>
    );
  }
  return <span title={target}>{call.opensPage ? pageAddress(target) : target}</span>;
}
