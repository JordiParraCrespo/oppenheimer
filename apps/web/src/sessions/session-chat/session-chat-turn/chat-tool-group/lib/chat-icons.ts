import {
  Bot,
  FilePen,
  FilePlus,
  FileText,
  Globe,
  ListTodo,
  type LucideIcon,
  MessageCircleQuestion,
  Plug,
  Search,
  SquareTerminal,
  Wrench,
} from '@oppenheimer/design-system-web/icons';
import { type ChatToolIcon, type ChatToolKind, toolIcon } from '@oppenheimer/frontend-consumer';

/** The icon each glyph name the shared classification gives (`toolIcon`) draws in a session's chat. */
const GLYPHS: Record<ChatToolIcon, LucideIcon> = {
  terminal: SquareTerminal,
  file: FileText,
  'file-edit': FilePen,
  'file-new': FilePlus,
  search: Search,
  globe: Globe,
  todo: ListTodo,
  subagent: Bot,
  plan: ListTodo,
  question: MessageCircleQuestion,
  plug: Plug,
  tool: Wrench,
};

/** The glyph a kind of call wears, on its line and on a group whose words are that kind's. */
export function chatToolIcon(kind: ChatToolKind): LucideIcon {
  return GLYPHS[toolIcon(kind)];
}
