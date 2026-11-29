/**
 * A follow-up's due job against the row as it is: a look claims its count
 * and stages the next job before its turn is queued, a job delivered twice
 * is one look, an ended follow-up wakes nothing, a cancel that lands while
 * the look is being queued stops it, the owner gone cancels it, and the
 * expiry ends it and is told by its rule. What each tool records is
 * `bot-check-back-tools.factory.spec.ts`; the table's constraints are
 * `bot-follow-ups.integration.spec.ts`.
 */
import { emptyScope } from '@oppenheimer/backend-authz';
import type { BotEntity } from '../../../../bots/domain/bot.entity';
import { FollowUpStore } from '../../../__tests__/follow-up-store.spec-support';
import { BotFollowUpResolver } from '../../../application/bot-follow-up.resolver';
import type { BotModelAccessResolver } from '../../../application/bot-model-access.resolver';
import type { BotOwnerScopeResolver } from '../../../application/bot-owner-scope.resolver';
import { BotTurnMapper } from '../../../bot-turn.mapper';
import type { BotTurnRepositoryPort } from '../../../database/bot-turn.repository.port';
import { BotFollowUpEntity } from '../../../domain/bot-follow-up.entity';
import { type FollowUpJob, firstFollowUpJob } from '../../../domain/bot-follow-up.policy';
import type { BotTurnEntity } from '../../../domain/bot-turn.entity';
import type { BotStreamPort } from '../../../infrastructure/bot-stream.port';
import { WakeOnFollowUpCommand } from '../wake-on-follow-up.command';
import { WakeOnFollowUpCommandHandler } from '../wake-on-follow-up.command-handler';

const BOT = {
  id: 'bot-1',
  createdByUserId: 'owner-1',
  provider: 'anthropic',
  model: 'claude-sonnet-5-5',
  effort: null,
};

function setup(options: { bot?: typeof BOT | null; member?: boolean } = {}) {
  const store = new FollowUpStore();
  const queued: BotTurnEntity[] = [];
  const turns = {
    enqueueOnce: vi.fn<BotTurnRepositoryPort['enqueueOnce']>(async (turn) => {
      // UQ_bot_turn_source: a key already queued is that turn.
      const same = queued.find((candidate) => candidate.sourceKey === turn.sourceKey);
      if (same) return { outcome: 'existing', turnId: same.id };
      queued.push(turn);
      return { outcome: 'staged', turnId: turn.id };
    }),
    findQueuedBySourcePrefix: vi.fn<BotTurnRepositoryPort['findQueuedBySourcePrefix']>(
      async (_organizationId, _botId, prefix) =>
        queued.filter((turn) => turn.status === 'queued' && turn.sourceKey?.startsWith(prefix)),
    ),
    findRunningIn: vi.fn<BotTurnRepositoryPort['findRunningIn']>(async () => null),
    finish: vi.fn<BotTurnRepositoryPort['finish']>(async () => true),
    requestCancel: vi.fn<BotTurnRepositoryPort['requestCancel']>(async () => true),
  } satisfies Partial<BotTurnRepositoryPort>;
  const stream = { publish: vi.fn<BotStreamPort['publish']>(async () => undefined) };
  const bot = options.bot === undefined ? BOT : options.bot;
  const access = {
    findBot: vi.fn<BotModelAccessResolver['findBot']>(async () => bot as unknown as BotEntity),
  };
  const owners = {
    resolve: vi.fn<BotOwnerScopeResolver['resolve']>(async () =>
      options.member === false ? null : emptyScope('owner-1', 'org-1'),
    ),
  };
  const repository = turns as unknown as BotTurnRepositoryPort;
  const handler = new WakeOnFollowUpCommandHandler(
    store,
    access as unknown as BotModelAccessResolver,
    owners as unknown as BotOwnerScopeResolver,
    new BotFollowUpResolver(store, repository, stream, new BotTurnMapper()),
  );
  const run = (job: FollowUpJob) => handler.execute(new WakeOnFollowUpCommand({ job }));

  /** A follow-up promised now, stored with its first job, as `check_back` leaves it. */
  async function promise(
    props: { notify?: 'changes' | 'outcome' | 'success'; deadlineAt?: Date } = {},
  ): Promise<FollowUpJob> {
    const now = new Date();
    const followUp = BotFollowUpEntity.start({
      organizationId: 'org-1',
      botId: 'bot-1',
      originTurnId: 'turn-1',
      conversationId: 'bot-1',
      target: 'staging.example.com/health',
      condition: 'answers 200 with status ok',
      notify: props.notify ?? 'outcome',
      deadlineAt: props.deadlineAt ?? new Date(now.getTime() + 3 * 60 * 60_000),
      credentialScopes: ['bots:write', 'sessions:read'],
      timeZone: 'Europe/Madrid',
      now,
    });
    const job = firstFollowUpJob(followUp, now, null);
    await store.start(followUp, job);
    return job;
  }

  return { store, queued, turns, run, promise };
}

describe('WakeOnFollowUpCommandHandler', () => {
  // What breaks this: the checks stopping because the look's turn forgot to
  // call check_back again, the problem this replaced.
  it('queues the look, as narrow as the promise, and stages the next check before it runs', async () => {
    const { store, queued, run, promise } = setup();
    const job = await promise();
    await run(job);
    expect(queued).toHaveLength(1);
    expect(queued[0]).toMatchObject({
      origin: 'check_back',
      lane: 'background',
      sourceKey: `check_back:${job.followUpId}:0`,
      requestedByUserId: 'owner-1',
      credentialScopes: ['bots:write', 'sessions:read'],
      timeZone: 'Europe/Madrid',
    });
    expect(store.stored(job.followUpId).looks).toBe(1);
    expect(store.jobs.at(-1)).toMatchObject({ followUpId: job.followUpId, step: 1, kind: 'look' });
  });

  // What breaks this: a job retried after its look claimed the count waking
  // the bot twice, or never, if the turn failed to queue the first time.
  it('is one look however often its job is delivered', async () => {
    const { store, queued, run, promise } = setup();
    const job = await promise();
    await run(job);
    await run(job);
    await run(job);
    expect(queued).toHaveLength(1);
    expect(store.stored(job.followUpId).looks).toBe(1);
    expect(store.jobs.filter((staged) => staged.step === 1)).toHaveLength(1);
  });

  // What breaks this: the restart case. The row, reloaded, is what the job
  // reads; nothing lives in the process that staged it.
  it('reads the follow-up as stored, so a job delivered after a restart looks once more', async () => {
    const { store, queued, run, promise } = setup();
    const first = await promise();
    await run(first);
    const second = store.jobs.at(-1) as FollowUpJob;
    await run(second);
    expect(queued.map((turn) => turn.sourceKey)).toEqual([
      `check_back:${first.followUpId}:0`,
      `check_back:${first.followUpId}:1`,
    ]);
  });

  // What breaks this: a check's report landing between the job's read and
  // its claim, the claim losing on the version, and the job returning as
  // done, so the follow-up is active with nothing ever due again.
  it('decides again when a report moved the row first, and still looks and stages the next', async () => {
    const { store, queued, run, promise } = setup();
    const job = await promise();
    const write = store.write.bind(store);
    let raced = false;
    vi.spyOn(store, 'write').mockImplementation(async (followUp, next) => {
      if (!raced) {
        raced = true;
        const report = store.stored(job.followUpId);
        report.record('unchanged', { state: null, evidence: null }, new Date());
        await write(report, null);
      }
      return write(followUp, next);
    });
    await run(job);
    expect(store.stored(job.followUpId)).toMatchObject({ looks: 1, lastOutcome: 'unchanged' });
    expect(store.jobs.at(-1)).toMatchObject({ step: 1, kind: 'look' });
    expect(queued).toHaveLength(1);
  });

  // What breaks this: a confirmation of verified health followed by more
  // checks, or a second confirmation from a job queued before it.
  it('wakes nothing once the follow-up completed', async () => {
    const { store, queued, run, promise } = setup();
    const job = await promise();
    await run(job);
    const followUp = store.stored(job.followUpId);
    followUp.record('done', { state: '200 ok', evidence: '200 {status: ok}' }, new Date());
    await store.write(followUp, null);
    await run(store.jobs.at(-1) as FollowUpJob);
    expect(queued).toHaveLength(1);
  });

  // What breaks this: a cancel with a job already queued still telling the
  // person what the next check found.
  it('wakes nothing for a follow-up cancelled with its job queued', async () => {
    const { store, queued, run, promise } = setup();
    const job = await promise();
    const followUp = store.stored(job.followUpId);
    followUp.cancel(new Date());
    await store.write(followUp, null);
    await run(job);
    expect(queued).toHaveLength(0);
  });

  // What breaks this: a cancel that read the queue just before the look's
  // turn was in it, so the turn runs and reports after the cancel.
  it('stops the look it queued when a cancel landed meanwhile', async () => {
    const { store, queued, turns, run, promise } = setup();
    const job = await promise();
    turns.enqueueOnce.mockImplementationOnce(async (turn) => {
      queued.push(turn);
      const followUp = store.stored(job.followUpId);
      followUp.cancel(new Date());
      await store.write(followUp, null);
      return { outcome: 'staged', turnId: turn.id };
    });
    await run(job);
    expect(queued[0].status).toBe('cancelled');
    expect(turns.finish).toHaveBeenCalledWith(queued[0], expect.anything());
  });

  it('cancels the follow-up and wakes nothing when its owner left the workspace', async () => {
    const { store, queued, run, promise } = setup({ member: false });
    const job = await promise();
    await run(job);
    expect(queued).toHaveLength(0);
    expect(store.stored(job.followUpId).status).toBe('cancelled');
  });

  describe('the deadline', () => {
    // What breaks this: a follow-up that never says it gave up, or one told
    // twice when its expiry job is delivered twice.
    it('expires on its expiry job and queues one turn telling the person', async () => {
      const { store, queued, run, promise } = setup({});
      const job = await promise({ deadlineAt: new Date(Date.now() + 30_000) });
      await run(job);
      const expiry = store.jobs.at(-1) as FollowUpJob;
      expect(expiry.kind).toBe('expire');
      await run(expiry);
      await run(expiry);
      expect(store.stored(job.followUpId)).toMatchObject({ status: 'expired', nextCheckAt: null });
      expect(queued.map((turn) => turn.sourceKey)).toEqual([
        `check_back:${job.followUpId}:0`,
        `check_back:${job.followUpId}:expired`,
      ]);
    });

    // What breaks this: the row expired, its telling failed to queue, and the
    // retried job skipped it, so the person never hears it gave up.
    it('tells the expiry on a retry when queueing it failed the first time', async () => {
      const { store, queued, turns, run, promise } = setup();
      const job = await promise({ deadlineAt: new Date(Date.now() + 30_000) });
      await run(job);
      const expiry = store.jobs.at(-1) as FollowUpJob;
      turns.enqueueOnce.mockRejectedValueOnce(new Error('lock timeout'));
      await expect(run(expiry)).rejects.toThrow('lock timeout');
      expect(store.stored(job.followUpId).status).toBe('expired');
      await run(expiry);
      expect(queued.map((turn) => turn.sourceKey)).toContain(
        `check_back:${job.followUpId}:expired`,
      );
    });

    it('expires quietly when the follow-up tells only a success', async () => {
      const { store, queued, run, promise } = setup();
      const job = await promise({ notify: 'success', deadlineAt: new Date(Date.now() + 30_000) });
      await run(job);
      await run(store.jobs.at(-1) as FollowUpJob);
      expect(store.stored(job.followUpId).status).toBe('expired');
      expect(queued).toHaveLength(1);
    });
  });
});
