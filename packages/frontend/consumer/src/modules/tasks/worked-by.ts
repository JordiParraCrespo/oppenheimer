import type { BotEntity } from '../bots/bot.entity';
import type { SessionEntity } from '../sessions/session.entity';
import type { TaskEntity } from './task.entity';

/**
 * The bots working a task, read off its linked sessions: a session a bot
 * started names that bot. Newest link first, each bot once. A session a
 * person, a script or an automation started names none, and neither does one
 * whose bot was deleted.
 */
export function botsWorking(
  task: Pick<TaskEntity, 'sessions'>,
  sessions: ReadonlyMap<string, Pick<SessionEntity, 'botId'>>,
  bots: ReadonlyMap<string, BotEntity>,
): BotEntity[] {
  const links = [...task.sessions].sort((a, b) => b.linkedAt.getTime() - a.linkedAt.getTime());
  const seen = new Set<string>();
  return links.flatMap((link) => {
    const botId = sessions.get(link.sessionId)?.botId;
    const bot = botId ? bots.get(botId) : undefined;
    if (!bot || seen.has(bot.id)) return [];
    seen.add(bot.id);
    return [bot];
  });
}
