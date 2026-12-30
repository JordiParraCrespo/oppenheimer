import {
  subscriptionKindOf,
  subscriptionUntilOf,
  watchStartOf,
} from '../domain/subscriptions/bot-subscription.policy';
import { knownTaskEvents } from '../domain/subscriptions/bot-task-wake.policy';

/**
 * Where a new watch starts, and what a stored one is read as. What breaks it:
 * a bot told of a task it already read, or never told of the one it started.
 */
describe('where a new watch starts', () => {
  const running = { seq: 3, state: 'running' as const };
  const ended = { seq: 3, state: 'completed' as const };

  it('is the first task of a session the bot started, however far it got', () => {
    expect(watchStartOf('first_task', ended)).toEqual({ watchedTurn: 1, known: null });
  });

  it('is the live task, or the next once the latest has ended and counts as told', () => {
    expect(watchStartOf('now', running)).toEqual({ watchedTurn: 3, known: null });
    expect(watchStartOf('now', ended)).toEqual({
      watchedTurn: 4,
      known: { lastTurn: 3, lastState: 'completed' },
    });
  });

  it('is the task the bot prompted, of which it knows nothing yet', () => {
    expect(watchStartOf({ turn: 5 }, ended)).toEqual({ watchedTurn: 5, known: null });
  });

  it('is the task the bot answered, whose question it already knows', () => {
    expect(watchStartOf({ answered: 3 }, running)).toEqual({
      watchedTurn: 3,
      known: { lastTurn: 3, lastState: 'requires_action' },
    });
  });
});

describe('a stored subscription', () => {
  it.each([
    ['pull_request', 'pull_request'],
    ['something_new', 'session'],
  ])('of the kind %s follows a %s', (stored, kind) => {
    expect(subscriptionKindOf(stored)).toBe(kind);
  });

  it.each([
    ['closed', 'closed'],
    ['something_new', 'task'],
  ])('until %s lasts until %s', (stored, until) => {
    expect(subscriptionUntilOf(stored)).toBe(until);
  });

  it('keeps the changes Plan still logs, and is none where none is stored', () => {
    expect(knownTaskEvents(['deleted', 'archived', 'created'])).toEqual(['created', 'deleted']);
    expect(knownTaskEvents(null)).toBeNull();
  });
});
