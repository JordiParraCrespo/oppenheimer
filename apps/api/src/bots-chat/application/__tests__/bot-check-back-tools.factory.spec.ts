import { Duration, Time } from '@oppenheimer/backend-core';
import { testId } from '../../../__tests__/ids.spec-support';
/**
 * The follow-up tools over their ports: `check_back` keeps a follow-up and
 * stages its first check only once it is stored, reuses one of the same
 * condition, and keeps another condition apart; `report_check` records what
 * a check found, says whether the person hears it, and keeps the turn quiet
 * when they do not or the follow-up ended; `list_follow_ups` and
 * `cancel_follow_up` read and stop them. When each job is due is
 * `bot-follow-up.policy.spec.ts`; the job itself is
 * `wake-on-follow-up.command-handler.spec.ts`.
 */

import { randomUUID } from 'node:crypto';
import { emptyScope } from '@oppenheimer/backend-authz';
import type { BotTurnOrigin } from '@oppenheimer/shared';
import { None, Option } from 'oxide.ts';
import {
  botMessageRepositoryFake,
  botStreamFake,
  botTurnRepositoryFake,
} from '../../__tests__/bot-chat-ports.spec-support';
import { CALL_AT, CALL_CLOCK } from '../../__tests__/call-clock.spec-support';
import { FollowUpStore } from '../../__tests__/follow-up-store.spec-support';
import type { BotMessageRepositoryPort } from '../../database/bot-message.repository.port';
import type { BotTurnRepositoryPort } from '../../database/bot-turn.repository.port';
import { NO_PERMISSIONS } from '../../domain/approvals/bot-tool-permission.policy';
import { QUIET_DATA_KEY } from '../../domain/follow-ups/bot-routine.policy';
import { BotMessageEntity } from '../../domain/messages/bot-message.entity';
import { BotTurnBudget } from '../../domain/turns/bot-turn-budget.policy';
import type { BotApprovalRequesterPort } from '../approvals/bot-approval-requester.port';
import { BotCheckBackToolsFactory } from '../follow-ups/bot-check-back-tools.factory';
import { BotFollowUpResolver } from '../follow-ups/bot-follow-up.resolver';
import type { BotToolContext } from '../tools/bot-tool.factory';

const ABOUT = 'staging.example.com/health';
const CONDITION = 'answers 200 with status ok';

function lookOpening(followUpId: string, turnId: string): BotMessageEntity {
  return BotMessageEntity.createNew({
    organizationId: testId('org-1'),
    botId: testId('bot-1'),
    turnId,
    role: 'event',
    content: 'Checking back.',
    event: {
      kind: 'check_back',
      chainId: followUpId,
      step: 0,
      chainStartedAt: CALL_AT.toISOString(),
      about: ABOUT,
    },
    steps: [],
    position: 0,
  });
}

function setup() {
  const store = new FollowUpStore();
  const openings = new Map<string, BotMessageEntity>();
  const messages = {
    findOpening: vi.fn<BotMessageRepositoryPort['findOpening']>(async (_organizationId, turnId) =>
      Option(openings.get(turnId)),
    ),
  } satisfies Partial<BotMessageRepositoryPort>;
  const turns = {
    findQueuedBySourcePrefix: vi.fn<BotTurnRepositoryPort['findQueuedBySourcePrefix']>(
      async () => [],
    ),
    findRunningIn: vi.fn<BotTurnRepositoryPort['findRunningIn']>(async () => None),
    finish: vi.fn<BotTurnRepositoryPort['finish']>(async () => true),
    requestCancel: vi.fn<BotTurnRepositoryPort['requestCancel']>(async () => true),
  } satisfies Partial<BotTurnRepositoryPort>;
  const stream = botStreamFake({ publish: async () => undefined });
  const factory = new BotCheckBackToolsFactory(
    botMessageRepositoryFake(messages),
    store,
    new BotFollowUpResolver(store, botTurnRepositoryFake(turns), stream, CALL_CLOCK),
    CALL_CLOCK,
  );
  const tools = new Map(factory.definitions().map((tool) => [tool.name, tool]));

  /** A turn: the person's message, another bot's ask, or a check of a follow-up. */
  function turn(
    options: { origin?: BotTurnOrigin; lane?: BotToolContext['lane']; checks?: string } = {},
  ) {
    const turnId = `turn-${Math.random().toString(36).slice(2)}`;
    if (options.checks) openings.set(turnId, lookOpening(options.checks, turnId));
    const context: BotToolContext = {
      owner: emptyScope(testId('owner-1'), testId('org-1')),
      organizationId: testId('org-1'),
      botId: testId('bot-1'),
      conversationId: 'bot-1',
      turnId,
      homeHostId: null,
      timeZone: 'Europe/Madrid',
      permission: 'auto',
      permissions: NO_PERMISSIONS,
      approvals: { request: vi.fn<BotApprovalRequesterPort['request']>() },
      budget: new BotTurnBudget(),
      clock: CALL_CLOCK,
      credentialScopes: ['bots:write'],
      origin: options.checks ? 'check_back' : (options.origin ?? 'message'),
      lane: options.checks ? 'background' : (options.lane ?? 'owner'),
    };
    return (name: string, input: unknown) => {
      const tool = tools.get(name);
      if (!tool) throw new Error(`No tool ${name}`);
      return tool.bind(context).run(input, { signal: new AbortController().signal });
    };
  }

  /** The follow-up a fresh turn promised, by id. */
  async function promise(input: Record<string, unknown> = { about: ABOUT, condition: CONDITION }) {
    const result = await turn()('check_back', input);
    expect(result.isError).toBe(false);
    const id = result.content.match(/Follow-up ([0-9a-f-]{36})/)?.[1];
    if (!id) throw new Error(`No follow-up in: ${result.content}`);
    return id;
  }

  return { store, turns, turn, promise, tools };
}

describe('BotCheckBackToolsFactory', () => {
  it('never asks: the tools only wake the bot and record what it found', () => {
    const { tools } = setup();
    for (const tool of tools.values()) expect(tool.traits.asks).toBe(false);
  });

  // What breaks this: a check is a turn of its own origin, so a GitHub ask's
  // check would be offered what its ask was denied, and a goal's set_goal.
  it('keeps check_back and report_check off a GitHub ask and a goal continuation', () => {
    const { tools } = setup();
    expect(tools.get('check_back')?.notOn).toEqual(expect.arrayContaining(['github', 'goal']));
    expect(tools.get('report_check')?.notOn).toEqual(expect.arrayContaining(['github', 'goal']));
  });

  describe('check_back', () => {
    // What breaks this: "Tell me if staging becomes healthy by 18:00" kept
    // nowhere, so a restart forgets it and the person cannot see or stop it.
    it('keeps the follow-up with its condition, rule and deadline, and stages its first check', async () => {
      const { store, promise } = setup();
      const deadline = Time.fromDate(CALL_AT).add(Duration.hours(3)).toDate();
      const id = await promise({
        about: ABOUT,
        condition: CONDITION,
        notify: 'success',
        deadline: deadline.toISOString(),
      });
      expect(store.stored(id)).toMatchObject({
        status: 'active',
        target: ABOUT,
        condition: CONDITION,
        notify: 'success',
        deadlineAt: deadline,
        conversationId: 'bot-1',
        credentialScopes: ['bots:write'],
        timeZone: 'Europe/Madrid',
      });
      expect(store.jobs).toEqual([
        expect.objectContaining({ followUpId: id, step: 0, kind: 'look' }),
      ]);
      expect(store.stored(id).nextCheckAt).toEqual(store.jobs[0].at);
    });

    // What breaks this: "Any news?" answered with a second promise of the
    // same thing, two chains checking it and telling the person twice.
    it('reuses the active follow-up of the same condition and says where it stands', async () => {
      const { store, promise, turn } = setup();
      const id = await promise();
      const again = await turn()('check_back', { about: ABOUT, condition: CONDITION });
      expect(again.isError).toBe(false);
      expect(again.content).toContain(`already follow this (follow-up ${id}`);
      expect(again.content).toContain('No check has verified');
      expect(store.rows.size).toBe(1);
      expect(store.jobs).toHaveLength(1);
    });

    it('keeps a different condition on the same target as a follow-up of its own', async () => {
      const { store, promise } = setup();
      await promise();
      await promise({ about: ABOUT, condition: 'runs version 0.4.2' });
      expect(store.rows.size).toBe(2);
    });

    // What breaks this: the bot telling the person "I'll check" when nothing
    // was stored, so nothing ever checks.
    it('fails, stores nothing and lets the turn try again when storing failed', async () => {
      const { store, turn } = setup();
      const call = turn();
      vi.spyOn(store, 'start').mockRejectedValueOnce(new Error('outbox down'));
      const failed = await call('check_back', { about: ABOUT });
      expect(failed.isError).toBe(true);
      expect(failed.content).not.toContain('is kept');
      expect(store.rows.size).toBe(0);
      const retried = await call('check_back', { about: ABOUT });
      expect(retried.content).toContain('is kept');
    });

    it('sets one follow-up a turn', async () => {
      const { store, turn } = setup();
      const call = turn();
      await call('check_back', { about: ABOUT });
      const second = await call('check_back', { about: 'something else' });
      expect(second.content).toContain('one per turn');
      expect(store.rows.size).toBe(1);
    });

    it('refuses a deadline past the day a follow-up lasts, or already gone, and stores nothing', async () => {
      const { store, turn } = setup();
      const far = Time.fromDate(CALL_AT).add(Duration.hours(25)).toDate().toISOString();
      const past = Time.fromDate(CALL_AT).subtract(Duration.minutes(1)).toDate().toISOString();
      expect((await turn()('check_back', { about: ABOUT, deadline: far })).isError).toBe(true);
      expect((await turn()('check_back', { about: ABOUT, deadline: past })).isError).toBe(true);
      expect(store.rows.size).toBe(0);
    });

    // What breaks this: a check starts with no bot chain, so one set on a
    // turn another bot asked lets the bots ask each other past its limits.
    it('refuses on a turn another bot asked and stores nothing', async () => {
      const { store, turn } = setup();
      const result = await turn({ lane: 'bots' })('check_back', { about: ABOUT });
      expect(result.isError).toBe(true);
      expect(store.rows.size).toBe(0);
    });

    // What breaks this: a check calling check_back to go on, as the old
    // chains had to, and stacking a second follow-up on its own.
    it("refuses in a check's own turn to promise the same thing again", async () => {
      const { store, promise, turn } = setup();
      const id = await promise();
      const result = await turn({ checks: id })('check_back', {
        about: ABOUT,
        condition: CONDITION,
      });
      expect(result.isError).toBe(true);
      expect(result.content).toContain('report_check');
      expect(store.rows.size).toBe(1);
    });
  });

  describe('report_check', () => {
    it('keeps the turn quiet for an unchanged check, and records when it looked', async () => {
      const { store, promise, turn } = setup();
      const id = await promise();
      const result = await turn({ checks: id })('report_check', { outcome: 'unchanged' });
      expect(result.data?.[QUIET_DATA_KEY]).toBe('true');
      expect(store.stored(id)).toMatchObject({
        status: 'active',
        lastOutcome: 'unchanged',
        lastCheckedAt: CALL_AT,
      });
    });

    // What breaks this: a temporary outage read as "not healthy", overwriting
    // the last verified state or ending the follow-up early.
    it('records an outage as not verified, quiet, keeping the last verified state and the checks', async () => {
      const { store, promise, turn } = setup();
      const id = await promise();
      await turn({ checks: id })('report_check', {
        outcome: 'changed',
        state: '503, deploy rolling out',
      });
      const outage = await turn({ checks: id })('report_check', {
        outcome: 'unverified',
        state: 'timeout',
      });
      expect(outage.data?.[QUIET_DATA_KEY]).toBe('true');
      expect(store.stored(id)).toMatchObject({
        status: 'active',
        lastOutcome: 'unverified',
        lastVerifiedState: '503, deploy rolling out',
      });
    });

    it('lets the person hear a change only when the follow-up tells changes', async () => {
      const { promise, turn } = setup();
      const changes = await promise({ about: ABOUT, notify: 'changes' });
      const outcome = await promise({ about: 'other', notify: 'outcome' });
      const heard = await turn({ checks: changes })('report_check', {
        outcome: 'changed',
        state: '503',
      });
      const quiet = await turn({ checks: outcome })('report_check', {
        outcome: 'changed',
        state: '503',
      });
      expect(heard.data?.[QUIET_DATA_KEY]).toBeUndefined();
      expect(heard.content).toContain('Tell the person');
      expect(quiet.data?.[QUIET_DATA_KEY]).toBe('true');
    });

    // What breaks this: verified health confirmed twice when the check's
    // turn or job runs again, or the checks going on after it.
    it('completes on a success with its evidence once; a second report of it is quiet', async () => {
      const { store, promise, turn } = setup();
      const id = await promise();
      const done = await turn({ checks: id })('report_check', {
        outcome: 'done',
        state: '200 ok',
        evidence: 'GET /health answered 200 {status: ok}',
      });
      expect(done.data?.[QUIET_DATA_KEY]).toBeUndefined();
      expect(done.content).toContain('Tell the person now, once');
      expect(store.stored(id)).toMatchObject({
        status: 'completed',
        evidence: 'GET /health answered 200 {status: ok}',
        nextCheckAt: null,
      });
      const again = await turn({ checks: id })('report_check', {
        outcome: 'done',
        state: '200 ok',
      });
      expect(again.data?.[QUIET_DATA_KEY]).toBe('true');
      expect(again.content).toContain('completed already');
    });

    // What breaks this: a check already running when the person cancelled
    // still telling them what it found.
    it('records nothing and keeps the turn quiet once the follow-up was cancelled', async () => {
      const { store, promise, turn } = setup();
      const id = await promise();
      const check = turn({ checks: id });
      await turn()('cancel_follow_up', { follow_up_id: id });
      const result = await check('report_check', { outcome: 'done', state: '200 ok' });
      expect(result.data?.[QUIET_DATA_KEY]).toBe('true');
      expect(store.stored(id)).toMatchObject({ status: 'cancelled', lastOutcome: null });
    });

    // What breaks this: a report whose write failed answered "already
    // reported" on the retry, so a success is never recorded and the checks
    // go on after the bot told the person it was done.
    it('lets the check report again when recording it failed', async () => {
      const { store, promise, turn } = setup();
      const id = await promise();
      const check = turn({ checks: id });
      vi.spyOn(store, 'write').mockRejectedValueOnce(new Error('db down'));
      const failed = await check('report_check', { outcome: 'done', state: '200 ok' });
      expect(failed.isError).toBe(true);
      const retried = await check('report_check', { outcome: 'done', state: '200 ok' });
      expect(retried.content).toContain('is done');
      expect(store.stored(id).status).toBe('completed');
    });

    // What breaks this: Postgres refusing a NUL the model wrote, so the
    // promise or the report fails outright.
    it('stores what the bot wrote without the NUL Postgres refuses', async () => {
      const { store, promise, turn } = setup();
      const id = await promise({ about: 'staging\u0000 health 😀', condition: CONDITION });
      await turn({ checks: id })('report_check', {
        outcome: 'changed',
        state: '503\u0000 rolling',
      });
      const row = store.rows.get(id);
      expect(row?.target).toBe('staging health 😀');
      expect(row?.lastVerifiedState).toBe('503 rolling');
    });

    // What breaks this: a state of only NUL stored as '', which the entity
    // refuses on every later load, wedging the follow-up and the bot's list.
    it('refuses text that is only NUL and leaves the follow-up readable', async () => {
      const { store, promise, turn } = setup();
      const id = await promise();
      const result = await turn({ checks: id })('report_check', {
        outcome: 'changed',
        state: '\u0000',
      });
      expect(result.isError).toBe(true);
      expect(store.stored(id)).toMatchObject({ status: 'active', lastVerifiedState: null });
      expect((await turn()('check_back', { about: '\u0000' })).isError).toBe(true);
      expect(store.rows.size).toBe(1);
    });

    it('refuses a done or changed report with no state, and records nothing', async () => {
      const { store, promise, turn } = setup();
      const id = await promise();
      const result = await turn({ checks: id })('report_check', { outcome: 'done' });
      expect(result.isError).toBe(true);
      expect(store.stored(id).lastOutcome).toBeNull();
    });

    it('says there is no follow-up outside a check of one', async () => {
      const { turn } = setup();
      const result = await turn()('report_check', { outcome: 'unchanged' });
      expect(result.content).toContain('not a check of a kept follow-up');
    });
  });

  describe('list_follow_ups and cancel_follow_up', () => {
    // What breaks this: "Any news?" answered from memory, or with no way to
    // tell a completed follow-up from one still checking.
    it('lists each follow-up with its status, what it checks and what was verified', async () => {
      const { promise, turn } = setup();
      const id = await promise();
      await turn({ checks: id })('report_check', {
        outcome: 'changed',
        state: '503, deploy rolling out',
      });
      const other = await promise({ about: 'release 0.4.2', condition: 'all four downloads' });
      await turn()('cancel_follow_up', { follow_up_id: other });
      const list = await turn()('list_follow_ups', {});
      expect(list.content).toContain(`${id} (active): ${ABOUT}`);
      expect(list.content).toContain('503, deploy rolling out');
      expect(list.content).toContain(`${other} (cancelled)`);
    });

    // What breaks this: a cancel that leaves the check already queued to run
    // and tell the person anyway.
    it('cancels the follow-up and the checks of it queued or running', async () => {
      const { store, turns, promise, turn } = setup();
      const id = await promise();
      const result = await turn()('cancel_follow_up', { follow_up_id: id });
      expect(result.content).toContain('is cancelled');
      expect(store.stored(id)).toMatchObject({ status: 'cancelled', endedAt: CALL_AT });
      expect(turns.findQueuedBySourcePrefix).toHaveBeenCalledWith(
        'org-1',
        'bot-1',
        `check_back:${id}:`,
      );
      expect(turns.findRunningIn).toHaveBeenCalledWith('org-1', 'bot-1');
    });

    // What breaks this: a cancel whose clean-up failed after the row
    // committed, retried, and answered as done without stopping the checks.
    it('stops the checks again when a cancel is retried after its clean-up failed', async () => {
      const { turns, promise, turn } = setup();
      const id = await promise();
      turns.findQueuedBySourcePrefix.mockRejectedValueOnce(new Error('db down'));
      expect((await turn()('cancel_follow_up', { follow_up_id: id })).isError).toBe(true);
      await turn()('cancel_follow_up', { follow_up_id: id });
      expect(turns.findQueuedBySourcePrefix).toHaveBeenCalledTimes(2);
    });

    it("refuses another bot's follow-up, or one that does not exist, and changes nothing", async () => {
      const { store, promise, turn } = setup();
      const id = await promise();
      const row = store.rows.get(id);
      if (!row) throw new Error('Not stored');
      store.rows.set(id, { ...row, botId: testId('bot-2') });
      const theirs = await turn()('cancel_follow_up', { follow_up_id: id });
      const none = await turn()('cancel_follow_up', { follow_up_id: randomUUID() });
      expect(theirs.isError).toBe(true);
      expect(none.isError).toBe(true);
      expect(store.stored(id).status).toBe('active');
    });
  });
});
