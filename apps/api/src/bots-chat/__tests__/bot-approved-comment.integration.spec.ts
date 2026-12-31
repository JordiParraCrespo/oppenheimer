import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { ConfigService } from '@nestjs/config';
import { emptyScope } from '@oppenheimer/backend-authz';
import { Duration, systemClock } from '@oppenheimer/backend-core';
import { OutboxMessageSchema, OutboxService } from '@oppenheimer/backend-ddd';
import type { OrganizationId, UserId } from '@oppenheimer/shared';
import { DataSource } from 'typeorm';
import { useTestDatabase } from '../../__tests__/integration-services';
import { commandBusFake, queryBusFake } from '../../__tests__/nest-fakes.spec-support';
import { BotCopyRegistry } from '../../bots/application/bot-copy.registry';
import { BotMapper } from '../../bots/database/bot.mapper';
import { BotOrmEntity } from '../../bots/database/bot.orm-entity';
import { BotRepository } from '../../bots/database/bot.repository';
import { BotDocumentMapper } from '../../bots/database/bot-document.mapper';
import { BotDocumentOrmEntity } from '../../bots/database/bot-document.orm-entity';
import { BotDocumentRevisionOrmEntity } from '../../bots/database/bot-document-revision.orm-entity';
import { BotSkillMapper } from '../../bots/database/bot-skill.mapper';
import type { BotEntity } from '../../bots/domain/bot.entity';
import { AddIssueCommentCommand } from '../../github/commands/add-issue-comment/add-issue-comment.command';
import { GithubHttp } from '../../github/infrastructure/github-http.adapter';
import { GithubIssuesAdapter } from '../../github/infrastructure/github-issues.adapter';
import { GithubPullsAdapter } from '../../github/infrastructure/github-pulls.adapter';
import { FindIssueQuery } from '../../github/queries/find-issue/find-issue.query';
import { AddPullRequestCommentCommand } from '../../pull-requests/commands/add-pull-request-comment/add-pull-request-comment.command';
import { AddPullRequestConversationCommentCommand } from '../../pull-requests/commands/add-pull-request-conversation-comment/add-pull-request-conversation-comment.command';
import { BotApprovedCallResolver } from '../application/approvals/bot-approved-call.resolver';
import { RunApprovedCallCommand } from '../commands/run-approved-call/run-approved-call.command';
import { RunApprovedCallCommandHandler } from '../commands/run-approved-call/run-approved-call.command-handler';
import { BotApprovalMapper } from '../database/bot-approval.mapper';
import { BotApprovalOrmEntity } from '../database/bot-approval.orm-entity';
import { BotApprovalRepository } from '../database/bot-approval.repository';
import { BotDecisionOrmEntity } from '../database/bot-decision.orm-entity';
import { BotMessageOrmEntity } from '../database/bot-message.orm-entity';
import { BotToolPermissionMapper } from '../database/bot-tool-permission.mapper';
import { BotTurnMapper } from '../database/bot-turn.mapper';
import { BotTurnOrmEntity } from '../database/bot-turn.orm-entity';
import type { BotTurnRepository } from '../database/bot-turn.repository';
import { BotApprovalEntity } from '../domain/approvals/bot-approval.entity';
import { NO_PERMISSIONS } from '../domain/approvals/bot-tool-permission.policy';
import {
  botRepositoryLookupResolverFake,
  botSessionWatchResolverFake,
} from '../modules/work/__tests__/work-collaborators.spec-support';
import { BotIssueToolsFactory } from '../modules/work/application/github/bot-issue-tools.factory';
import { BotPullRequestToolsFactory } from '../modules/work/application/github/bot-pull-request-tools.factory';
import { botStreamFake } from './bot-chat-ports.spec-support';
import {
  botTurnRepository,
  insertBot,
  insertOrganization,
  insertUser,
  messageWrites,
  sentTurn,
} from './bot-rows.spec-support';
import { botToolboxOver } from './bot-toolbox.spec-support';
import {
  botApprovalRequestFactoryFake,
  botOwnerPermissionsResolverFake,
  botOwnerScopeResolverFake,
  botPermissionsResolverFake,
} from './bots-chat-collaborators.spec-support';

/**
 * An approved GitHub comment against a real Postgres and a GitHub on this
 * machine that counts what it was sent: the real handler, toolbox, comment
 * tools and GitHub adapters between them. What breaks it: a job run again
 * after GitHub took the comment and the answer or the result was lost posting
 * a second one; two workers on one approval both posting; the person told a
 * comment that may be up was not posted; a comment dropped because a worker
 * died before it was sent; and two approvals of the same words posting once.
 */
const INSTALLATION = '11111111-1111-4111-8111-111111111111';
const ADDRESS = { installation_id: INSTALLATION, github_repo_id: 7, number: 3 };

type Answer = 'ok' | 'cut' | 'garbled' | 'bad-gateway' | 'forbidden';

describe('an approved GitHub comment (integration)', () => {
  let dataSource: DataSource;
  let bots: BotRepository;
  let turns: BotTurnRepository;
  let approvals: BotApprovalRepository;
  let organizationId: OrganizationId;
  let userId: UserId;
  let bot: BotEntity;
  let github: Server;
  let config: ConfigService;
  let posted: { path: string; body: string }[];
  let answers: Answer[];
  /** Resolves when the stub may answer; a test that holds a post replaces it. */
  let release: Promise<void>;
  let arrived: () => void;

  beforeAll(async () => {
    const db = await useTestDatabase();
    dataSource = new DataSource({
      type: 'postgres',
      url: db.url,
      entities: [
        BotOrmEntity,
        BotDocumentOrmEntity,
        BotDocumentRevisionOrmEntity,
        BotTurnOrmEntity,
        BotMessageOrmEntity,
        BotApprovalOrmEntity,
        BotDecisionOrmEntity,
        OutboxMessageSchema,
      ],
      synchronize: false,
    });
    await dataSource.initialize();
    const outbox = new OutboxService(dataSource);
    bots = new BotRepository(
      dataSource.getRepository(BotOrmEntity),
      new BotMapper(),
      new BotDocumentMapper(),
      new BotSkillMapper(),
      new BotCopyRegistry(),
      outbox,
    );
    turns = botTurnRepository(dataSource, outbox);
    approvals = new BotApprovalRepository(
      dataSource.getRepository(BotApprovalOrmEntity),
      new BotApprovalMapper(),
      outbox,
      new BotTurnMapper(),
      messageWrites,
      new BotToolPermissionMapper(),
    );
    github = createServer((request, response) => {
      let raw = '';
      request.on('data', (chunk) => {
        raw += chunk;
      });
      request.on('end', async () => {
        const answer = answers.shift() ?? 'ok';
        if (answer === 'forbidden') {
          response.writeHead(403, { 'content-type': 'application/json' });
          response.end(JSON.stringify({ message: 'Resource not accessible' }));
          return;
        }
        posted.push({ path: request.url ?? '', body: (JSON.parse(raw) as { body: string }).body });
        arrived();
        await release;
        if (answer === 'cut') {
          request.socket.destroy();
          return;
        }
        response.writeHead(answer === 'bad-gateway' ? 502 : 201, {
          'content-type': 'application/json',
        });
        response.end(
          answer === 'garbled'
            ? '<html>'
            : JSON.stringify({ html_url: `https://github.test/comment/${posted.length}` }),
        );
      });
    });
    await new Promise<void>((resolve) => github.listen(0, '127.0.0.1', resolve));
    const { port } = github.address() as AddressInfo;
    config = new ConfigService({ githubApp: { apiBaseUrl: `http://127.0.0.1:${port}` } });
  }, 180000);

  afterAll(async () => {
    github?.closeAllConnections();
    await new Promise((resolve) => (github ? github.close(resolve) : resolve(null)));
    await dataSource?.destroy();
  });

  beforeEach(async () => {
    posted = [];
    answers = [];
    release = Promise.resolve();
    arrived = () => undefined;
    organizationId = await insertOrganization(dataSource);
    userId = await insertUser(dataSource);
    bot = await insertBot(bots, { organizationId, userId, name: 'Glm Bot' });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /** A worker of its own: nothing it holds in memory reaches the next one. */
  function worker(
    store = approvals,
    ownerScope = async () => emptyScope(userId, organizationId),
    lookup: () => Promise<void> = async () => undefined,
  ) {
    const http = new GithubHttp(config);
    const issues = new GithubIssuesAdapter(http);
    const pulls = new GithubPullsAdapter(http);
    const credential = { token: 'local-only', bucket: 'user:1' as const };
    const queries = queryBusFake(async (query) => {
      if (!(query instanceof FindIssueQuery)) throw new Error('An unexpected query');
      await lookup();
      return {
        repository: { fullName: 'acme/api', installationId: INSTALLATION, githubRepoId: 7 },
        issue: { number: 3, title: 'It broke' },
      };
    });
    const commands = commandBusFake(async (command) => {
      if (
        command instanceof AddIssueCommentCommand ||
        command instanceof AddPullRequestConversationCommentCommand
      ) {
        const { address, body } = command;
        return issues.createIssueComment(credential, 'acme/api', address.number, body);
      }
      if (command instanceof AddPullRequestCommentCommand) {
        return pulls.createReviewComment(credential, 'acme/api', command.address.number, {
          ...command.comment,
          commitId: 'a'.repeat(40),
        });
      }
      throw new Error('An unexpected command');
    });
    const handler = new RunApprovedCallCommandHandler(
      store,
      bots,
      turns,
      botStreamFake({ publish: async () => undefined }),
      new BotApprovedCallResolver(
        botOwnerScopeResolverFake({ resolve: ownerScope }),
        botToolboxOver(
          new BotIssueToolsFactory(queries, commands, botRepositoryLookupResolverFake()),
          new BotPullRequestToolsFactory(queries, commands, botSessionWatchResolverFake()),
        ),
        botOwnerPermissionsResolverFake({
          heldScopes: async () => new Set(['pulls:read', 'pulls:write'] as const),
        }),
        botPermissionsResolverFake({ forBot: async () => NO_PERMISSIONS }),
        store,
        botApprovalRequestFactoryFake(),
        systemClock,
      ),
    );
    return (approvalId: string) =>
      handler.execute(new RunApprovedCallCommand({ approvalId, by: 'Ana' }));
  }

  /** The repository as a worker that dies before it can write the call's result. */
  function storeThatDies(): BotApprovalRepository {
    const dying = Object.create(approvals) as BotApprovalRepository;
    dying.saveTransition = async () => {
      throw new Error('the worker died');
    };
    return dying;
  }

  async function approved(
    tool = 'comment_on_issue',
    input: Record<string, unknown> = { ...ADDRESS, body: 'Fixed in main' },
  ): Promise<string> {
    const { turn, message } = sentTurn(bot, userId, 'Comment on it');
    await turns.enqueue(turn, message, null);
    const card = BotApprovalEntity.request({
      organizationId,
      botId: bot.id,
      turnId: turn.id,
      tool,
      input,
      summary: 'Comment on acme/api #3',
    });
    expect(await approvals.insertPending(card)).toBe('inserted');
    card.approve(userId, new Date());
    expect(await approvals.saveTransition(card)).toBe(true);
    return card.id;
  }

  const stored = async (id: string) => (await approvals.findForRun(id)).unwrap();

  /** Every later attempt of the queue's, long enough after that nothing is still in flight. */
  async function retryLater(id: string): Promise<void> {
    vi.useFakeTimers({
      toFake: ['Date'],
      now: systemClock.now().add(Duration.minutes(10)).toEpochMilliseconds(),
    });
    await worker()(id);
    await worker()(id);
  }

  async function reports(id: string): Promise<string[]> {
    const rows: { content: string }[] = await dataSource.query(
      `SELECT content FROM bot_message WHERE "botId" = $1 AND event->>'approvalId' = $2`,
      [bot.id, id],
    );
    return rows.map((row) => row.content);
  }

  it.each([
    ['comment_on_issue', { ...ADDRESS, body: 'Fixed in main' }],
    ['comment_on_pull_request', { ...ADDRESS, body: 'Fixed in main', side: 'RIGHT' }],
    [
      'comment_on_pull_request',
      { ...ADDRESS, body: 'Fixed in main', path: 'a.ts', line: 2, side: 'RIGHT' },
    ],
  ])(
    'posts %s once when the worker dies after GitHub took it, and says it may be there',
    async (tool, input) => {
      const id = await approved(tool, input);
      await expect(worker(storeThatDies())(id)).rejects.toThrow('the worker died');
      expect(posted).toHaveLength(1);

      // At once, nobody can tell a dead worker from a slow one: it waits, and reports nothing.
      expect(await worker()(id)).toEqual({ comeBackAt: expect.any(Date) });
      expect(await stored(id)).toMatchObject({ status: 'approved', result: null });
      await retryLater(id);

      expect(posted).toHaveLength(1);
      const after = await stored(id);
      expect(after.status).toBe('failed');
      expect(after.result).toContain('may already be on GitHub');
      // The bot is told once, whatever the queue repeats.
      expect(await reports(id)).toHaveLength(1);
      const [report] = await dataSource.query(
        `SELECT event->'cause'->>'code' AS code FROM bot_message WHERE event->>'approvalId' = $1`,
        [id],
      );
      expect(report).toEqual({ code: 'commentUnconfirmed' });
    },
  );

  it.each(['cut', 'garbled', 'bad-gateway'] as const)(
    'says the comment may be there when GitHub took it and its answer was lost (%s)',
    async (answer) => {
      answers = [answer];
      const id = await approved();
      await worker()(id);
      await retryLater(id);
      expect(posted).toHaveLength(1);
      const after = await stored(id);
      expect(after.status).toBe('failed');
      expect(after.result).toContain('may already be on GitHub');
    },
  );

  it('says GitHub refused, not that the comment may be there, when it answered no', async () => {
    answers = ['forbidden'];
    const id = await approved();
    await worker()(id);
    const after = await stored(id);
    expect(after.status).toBe('failed');
    expect(after.result).toContain('GITHUB_017');
    expect(after.result).not.toContain('may already be on GitHub');
  });

  it('posts from the retry when the worker died before anything was sent', async () => {
    const id = await approved();
    const dying = worker(approvals, async () => {
      throw new Error('the worker died');
    });
    await expect(dying(id)).rejects.toThrow('the worker died');
    await worker()(id);
    expect(posted).toHaveLength(1);
    expect(await stored(id)).toMatchObject({
      status: 'approved',
      result: 'Commented on issue #3: https://github.test/comment/1',
    });
  });

  it('posts from the retry when the claim itself could not be written', async () => {
    const id = await approved();
    const down = Object.create(approvals) as BotApprovalRepository;
    down.startCall = async () => {
      throw new Error('the database is away');
    };
    await expect(worker(down)(id)).rejects.toThrow('the database is away');
    expect(posted).toEqual([]);
    await worker()(id);
    expect(posted).toHaveLength(1);
    expect((await stored(id)).status).toBe('approved');
  });

  it('gives the claim to one of many workers at once, and none to another workspace', async () => {
    const id = await approved();
    const card = await stored(id);
    const foreign = BotApprovalEntity.create({
      id,
      props: { ...card.getProps(), organizationId: await insertOrganization(dataSource) },
    });
    expect(await approvals.startCall(foreign, new Date())).toBe(false);
    const claims = await Promise.all(
      Array.from({ length: 8 }, () => approvals.startCall(card, new Date())),
    );
    expect(claims.filter(Boolean)).toHaveLength(1);
  });

  it('posts once for two workers on one approval, and keeps the answer of the one that posted', async () => {
    const id = await approved();
    let open: () => void = () => undefined;
    release = new Promise((resolve) => {
      open = resolve;
    });
    const reached = new Promise<void>((resolve) => {
      arrived = resolve;
    });
    const first = worker()(id);
    await reached;
    const second = worker()(id);
    // The second must settle while the first still waits on GitHub.
    const settled = await Promise.race([
      second.then(({ comeBackAt }) => comeBackAt),
      new Promise((resolve) => setTimeout(() => resolve('posting'), 1_500)),
    ]);
    open();
    await Promise.all([first, second]);

    // It is told to come back, not that the comment failed.
    expect(settled).toBeInstanceOf(Date);
    expect(posted).toHaveLength(1);
    expect(await stored(id)).toMatchObject({
      status: 'approved',
      result: 'Commented on issue #3: https://github.test/comment/1',
    });
    expect(await reports(id)).toHaveLength(1);
  });

  /** A worker held in its lookup, before any claim, until `fail` breaks that lookup. */
  function heldBeforeTheClaim(id: string) {
    let fail: () => void = () => undefined;
    const broken = new Promise<void>((_, reject) => {
      fail = () => reject(new Error('the lookup failed'));
    });
    let entered: () => void = () => undefined;
    const looking = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const run = worker(approvals, undefined, () => {
      entered();
      return broken;
    })(id);
    return { run, looking, fail };
  }

  it('keeps the answer of the worker that posted when another failed before its claim', async () => {
    const id = await approved();
    const stale = heldBeforeTheClaim(id);
    await stale.looking;
    let open: () => void = () => undefined;
    release = new Promise((resolve) => {
      open = resolve;
    });
    const reached = new Promise<void>((resolve) => {
      arrived = resolve;
    });
    const claimant = worker()(id);
    await reached;
    stale.fail();
    const staleOutcome = await stale.run;
    open();
    await claimant;

    expect(posted).toHaveLength(1);
    expect(await stored(id)).toMatchObject({
      status: 'approved',
      result: 'Commented on issue #3: https://github.test/comment/1',
    });
    const told = await reports(id);
    expect(told).toHaveLength(1);
    expect(told[0]).toContain('https://github.test/comment/1');
    // Its job stays in the queue: the claimant could still have died.
    expect(staleOutcome).toEqual({ comeBackAt: expect.any(Date) });
  });

  it('settles an abandoned claim from the worker that failed before its own', async () => {
    const id = await approved();
    const stale = heldBeforeTheClaim(id);
    await stale.looking;
    await expect(worker(storeThatDies())(id)).rejects.toThrow('the worker died');
    stale.fail();
    expect(await stale.run).toEqual({ comeBackAt: expect.any(Date) });
    expect(await stored(id)).toMatchObject({ status: 'approved', result: null });

    await retryLater(id);
    expect(posted).toHaveLength(1);
    const after = await stored(id);
    expect(after.status).toBe('failed');
    expect(after.result).toContain('may already be on GitHub');
    expect(await reports(id)).toHaveLength(1);
  });

  it('reports a lookup that failed when no worker has claimed the comment', async () => {
    const id = await approved();
    const alone = heldBeforeTheClaim(id);
    await alone.looking;
    alone.fail();
    expect(await alone.run).toEqual({ comeBackAt: null });
    expect(posted).toEqual([]);
    const after = await stored(id);
    expect(after.status).toBe('failed');
    expect(after.result).not.toContain('may already be on GitHub');
    expect(await reports(id)).toHaveLength(1);
  });

  it('posts both of two approvals for the same words on the same issue', async () => {
    const one = await approved();
    await worker()(one);
    const two = await approved();
    await worker()(two);
    expect(posted.map((comment) => comment.body)).toEqual(['Fixed in main', 'Fixed in main']);
    expect((await stored(one)).status).toBe('approved');
    expect((await stored(two)).status).toBe('approved');
  });
});
