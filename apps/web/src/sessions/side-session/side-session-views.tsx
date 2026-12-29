import { ChatViewIcons } from '../components/chat-view-icons';
import { useChatReading } from '../hooks/use-session-chat';
import type { PaneReading } from '../lib/chat-view';

/** Terminal / Chat for the head around a side session, once the session has a chat. */
export function SideSessionViews({ reading }: { reading: PaneReading }) {
  const { offered } = useChatReading(reading);
  if (!offered) return null;
  return <ChatViewIcons view={reading.view} onViewChange={reading.onViewChange} />;
}
