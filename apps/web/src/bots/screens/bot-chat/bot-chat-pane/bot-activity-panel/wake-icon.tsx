import {
  AlarmClock,
  Brain,
  CircleAlert,
  CircleCheck,
  Eye,
  GitMerge,
  GitPullRequest,
  Hand,
  ListTodo,
  Repeat,
  Target,
  Terminal,
} from '@oppenheimer/design-system-web/icons';
import type { BotMessageEvent } from '@oppenheimer/shared/schemas/bot';

/** A thing that reached the bot, as a glyph. Props only. */
export function WakeIcon({ event }: { event: BotMessageEvent }) {
  switch (event.kind) {
    case 'session':
      if (event.state === 'requires_action') return <Hand />;
      if (event.state === 'failed') return <CircleAlert />;
      return event.state === 'completed' ? <CircleCheck /> : <Eye />;
    case 'pull_request':
      if (event.event === 'check_failed') return <CircleAlert />;
      return event.event === 'pr_merged' ? <GitMerge /> : <GitPullRequest />;
    case 'check_back':
      return <Eye />;
    case 'routine':
      return <AlarmClock />;
    case 'task':
      return <ListTodo />;
    case 'dream':
      return <Brain />;
    case 'loop':
      return <Repeat />;
    case 'goal':
      return <Target />;
    case 'job':
      return event.state === 'succeeded' ? <Terminal /> : <CircleAlert />;
    default:
      return null;
  }
}
