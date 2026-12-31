import { Injectable } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { REVIEW_COMMENT_MAX } from '@oppenheimer/shared';
import { z } from 'zod';
import { AddIssueCommentCommand } from '../../../../../github/commands/add-issue-comment/add-issue-comment.command';
import {
  type CreatedIssue,
  CreateIssueCommand,
} from '../../../../../github/commands/create-issue/create-issue.command';
import type { GithubListRead } from '../../../../../github/infrastructure/github-app.port';
import { GITHUB_ISSUE_STATE_FILTERS } from '../../../../../github/infrastructure/github-issues.port';
import { FindIssueQuery } from '../../../../../github/queries/find-issue/find-issue.query';
import { FindIssueCommentsQuery } from '../../../../../github/queries/find-issue-comments/find-issue-comments.query';
import { FindIssuesQuery } from '../../../../../github/queries/find-issues/find-issues.query';
import {
  type BotToolArea,
  type BotToolCallContext,
  type BotToolDefinition,
  BotToolRefusal,
  defineBotTool,
  repositorySubject,
} from '../../../../application/tools/bot-tool.factory';
import { NOT_ON_A_GITHUB_ASK } from '../../../../domain/channels/bot-github-answer.policy';
import { promptText } from '../../../../domain/tools/bot-prompt-text.policy';
import { cut, formatToolList } from '../../../../domain/tools/bot-tool-text.policy';
import { postGithubComment } from './bot-github-comment.policy';
import { describeTarget, UNTRUSTED_NOTE, WRITTEN_ON_CARD_MAX } from './bot-github-text.policy';
import {
  describeIssue,
  describeIssueComments,
  describeIssueRow,
  ISSUE_COMMENTS_SHOWN,
  ISSUES_LIMIT_MAX,
  type IssueCommentView,
  type IssueView,
} from './bot-issue-text.policy';
import { BotRepositoryLookupResolver } from './bot-repository-lookup.resolver';

/** The two ids a repository is named by, as list_repositories gives them. */
const repository = {
  installation_id: z.uuid().describe(promptText('github/tools-issue.repository-installation-id')),
  github_repo_id: z
    .number()
    .int()
    .positive()
    .describe(promptText('github/tools-issue.repository-github-repo-id')),
};

const issue = {
  ...repository,
  number: z.number().int().positive().describe(promptText('github/tools-issue.issue-number')),
};

/** How many issues a list shows when the model names no limit. */
const ISSUES_LIMIT_DEFAULT = 20;

/** GitHub's own limit on an issue title. */
const TITLE_LIMIT = 256;

/** The most labels a filter, or labels and assignees an issue, takes in one call. */
const ISSUE_TAGS_MAX = 10;
const LOGIN = z.string().trim().min(1).max(39);
const LABEL = z.string().trim().min(1).max(50);

type RepositoryInput = { installation_id: string; github_repo_id: number };

interface IssueRead {
  repository: { fullName: string; installationId: string; githubRepoId: number };
  issue: IssueView;
}

/**
 * GitHub issues: read a repository's issues and one with
 * its conversation, open one, comment on one. Reads go through the
 * workspace's installations; the writes ask first under Auto and
 * are made with the owner's own GitHub user token, so GitHub records the
 * person. Titles, bodies and comments come back fenced as data. Issues need
 * the App's Issues permission; without it each tool says so.
 */
@Injectable()
export class BotIssueToolsFactory implements BotToolArea {
  /** Where Settings → Permissions lists these tools. */
  readonly group = 'github' as const;

  constructor(
    private readonly queryBus: QueryBus,
    private readonly commandBus: CommandBus,
    private readonly repositories: BotRepositoryLookupResolver,
  ) {}

  definitions(): readonly BotToolDefinition[] {
    return [this.listIssues(), this.getIssue(), this.createIssue(), this.commentOnIssue()];
  }

  private listIssues(): BotToolDefinition {
    return defineBotTool({
      name: 'list_issues',
      readOnly: true,
      scope: 'pulls:read',
      description: promptText('github/tools-issue.list-issues', {
        issuesLimitMax: String(ISSUES_LIMIT_MAX),
      }),
      input: z.object({
        ...repository,
        state: z
          .enum(GITHUB_ISSUE_STATE_FILTERS)
          .default('open')
          .describe(promptText('github/tools-issue.list-issues-state')),
        labels: z
          .array(LABEL)
          .max(ISSUE_TAGS_MAX)
          .default([])
          .describe(
            promptText('github/tools-issue.list-issues-labels', { max: String(ISSUE_TAGS_MAX) }),
          ),
        assignee: LOGIN.optional().describe(promptText('github/tools-issue.list-issues-assignee')),
        author: LOGIN.optional().describe(promptText('github/tools-issue.list-issues-author')),
        limit: z
          .number()
          .int()
          .min(1)
          .max(ISSUES_LIMIT_MAX)
          .default(ISSUES_LIMIT_DEFAULT)
          .describe(
            promptText('github/tools-issue.list-issues-limit', {
              max: String(ISSUES_LIMIT_MAX),
              default: String(ISSUES_LIMIT_DEFAULT),
            }),
          ),
      }),
      run: async (input, context) => {
        const {
          repository: repo,
          issues: { items: issues, stoppedShort },
        } = await this.queryBus.execute<
          FindIssuesQuery,
          { repository: { fullName: string }; issues: GithubListRead<IssueView> }
        >(
          new FindIssuesQuery({
            scope: context.owner,
            repository: repositoryOf(input),
            filter: {
              state: input.state,
              labels: input.labels,
              assignee: input.assignee ?? null,
              creator: input.author ?? null,
            },
            limit: input.limit,
          }),
        );
        const listing = formatToolList(
          `Issues in ${repo.fullName}, ${input.state} (titles ${UNTRUSTED_NOTE})`,
          issues.map((row) => describeIssueRow(row, context)),
          `No ${input.state === 'all' ? '' : `${input.state} `}issues in ${repo.fullName} match.`,
        );
        if (stoppedShort)
          return `${listing}\n${promptText('github/tools-issue.list-issues-cut-short')}`;
        return issues.length < input.limit
          ? listing
          : promptText('github/tools-issue.list-issues-first-shown-there', {
              listing,
              limit: String(input.limit),
            });
      },
    });
  }

  private getIssue(): BotToolDefinition {
    return defineBotTool({
      name: 'get_issue',
      readOnly: true,
      scope: 'pulls:read',
      description: promptText('github/tools-issue.get-issue', {
        issueCommentsShown: String(ISSUE_COMMENTS_SHOWN),
      }),
      input: z.object(issue),
      run: async (input, context) => {
        const address = issueAddressOf(input);
        const [read, comments] = await Promise.allSettled([
          this.issue(context, input),
          this.queryBus.execute<FindIssueCommentsQuery, GithubListRead<IssueCommentView>>(
            new FindIssueCommentsQuery({ scope: context.owner, address }),
          ),
        ]);
        if (read.status === 'rejected') throw read.reason;
        return [
          ...describeIssue(read.value.repository, read.value.issue, context),
          ...describeIssueComments(comments, context),
        ].join('\n');
      },
    });
  }

  private createIssue(): BotToolDefinition {
    return defineBotTool({
      name: 'create_issue',
      scope: 'pulls:write',
      notOn: NOT_ON_A_GITHUB_ASK,
      asks: true,
      sharesOutside: true,
      subject: async (input, context) =>
        repositorySubject(input, await this.repositoryName(context, input).catch(() => null)),
      description: promptText('github/tools-issue.create-issue', {
        titleMax: String(TITLE_LIMIT),
        bodyMax: String(REVIEW_COMMENT_MAX),
        tagsMax: String(ISSUE_TAGS_MAX),
      }),
      input: z.object({
        ...repository,
        title: z
          .string()
          .trim()
          .min(1)
          .max(TITLE_LIMIT)
          .describe(
            promptText('github/tools-issue.create-issue-title', { max: String(TITLE_LIMIT) }),
          ),
        body: z
          .string()
          .trim()
          .max(REVIEW_COMMENT_MAX)
          .optional()
          .describe(promptText('github/tools-issue.create-issue-body')),
        labels: z
          .array(LABEL)
          .max(ISSUE_TAGS_MAX)
          .default([])
          .describe(
            promptText('github/tools-issue.create-issue-labels', { max: String(ISSUE_TAGS_MAX) }),
          ),
        assignees: z
          .array(LOGIN)
          .max(ISSUE_TAGS_MAX)
          .default([])
          .describe(
            promptText('github/tools-issue.create-issue-assignees', {
              max: String(ISSUE_TAGS_MAX),
            }),
          ),
      }),
      // A repository the installations no longer cover raises no card.
      normalize: async (input, context) => {
        await this.repositoryName(context, input);
        return input;
      },
      summarize: async (input, context) => {
        const extras = [
          input.labels.length ? `labels ${input.labels.join(', ')}` : '',
          input.assignees.length ? `assigned to ${input.assignees.join(', ')}` : '',
        ].filter(Boolean);
        const tail = extras.length ? ` (${extras.join('; ')})` : '';
        return `Open an issue in ${await this.repositoryName(context, input)}: "${cut(input.title, WRITTEN_ON_CARD_MAX)}"${tail}`;
      },
      run: async (input, context) => {
        const created = await this.commandBus.execute<CreateIssueCommand, CreatedIssue>(
          new CreateIssueCommand({
            scope: context.owner,
            repository: repositoryOf(input),
            issue: {
              title: input.title,
              body: input.body,
              labels: input.labels,
              assignees: input.assignees,
            },
          }),
        );
        return `Opened issue #${created.number}: ${created.htmlUrl}`;
      },
    });
  }

  private commentOnIssue(): BotToolDefinition {
    return defineBotTool({
      name: 'comment_on_issue',
      scope: 'pulls:write',
      notOn: NOT_ON_A_GITHUB_ASK,
      asks: true,
      sharesOutside: true,
      subject: async (input, context) =>
        repositorySubject(input, await this.repositoryName(context, input).catch(() => null)),
      description: promptText('github/tools-issue.comment-on-issue', {
        bodyMax: String(REVIEW_COMMENT_MAX),
      }),
      input: z.object({
        ...issue,
        body: z
          .string()
          .trim()
          .min(1)
          .max(REVIEW_COMMENT_MAX)
          .describe(promptText('github/tools-issue.comment-on-issue-body')),
      }),
      // Only an issue that exists, and is not a pull request, raises a card.
      normalize: async (input, context) => {
        await this.issue(context, input);
        return input;
      },
      summarize: async (input, context) => {
        const read = await this.issue(context, input).catch(() => null);
        const target = read
          ? describeTarget(read.repository.fullName, read.issue.number, read.issue.title)
          : `issue #${input.number} (repo ${input.github_repo_id})`;
        return `Comment on ${target}: "${cut(input.body, WRITTEN_ON_CARD_MAX)}"`;
      },
      run: async (input, context) => {
        // Under Full access too: GitHub would take a pull request's number here.
        await this.issue(context, input);
        const posted = await postGithubComment(context, () =>
          this.commandBus.execute<AddIssueCommentCommand, { htmlUrl: string }>(
            new AddIssueCommentCommand({
              scope: context.owner,
              address: issueAddressOf(input),
              body: input.body,
            }),
          ),
        );
        return `Commented on issue #${input.number}: ${posted.htmlUrl}`;
      },
    });
  }

  private issue(
    context: BotToolCallContext,
    input: RepositoryInput & { number: number },
  ): Promise<IssueRead> {
    return this.queryBus.execute<FindIssueQuery, IssueRead>(
      new FindIssueQuery({ scope: context.owner, address: issueAddressOf(input) }),
    );
  }

  /** owner/name of a repository the installation covers; a refusal when it covers none by that id. */
  private async repositoryName(
    context: BotToolCallContext,
    input: RepositoryInput,
  ): Promise<string> {
    const lookup = await this.repositories.find(
      context.owner,
      [input.installation_id],
      input.github_repo_id,
    );
    if (lookup.failures.length > 0) throw lookup.failures[0];
    const found = lookup.found?.repository;
    if (!found) {
      throw new BotToolRefusal(
        promptText('github/tools-issue.installation-lacks-repository', {
          installationId: input.installation_id,
          githubRepoId: String(input.github_repo_id),
        }),
      );
    }
    if (found.archived) {
      throw new BotToolRefusal(
        promptText('github/tools-issue.repository-name-archived-github-takes', {
          fullName: found.fullName,
        }),
      );
    }
    return found.fullName;
  }
}

/** A bot names a repository by its installation: its tools reach only what the App does. */
function repositoryOf(input: RepositoryInput) {
  return {
    kind: 'installation' as const,
    installationId: input.installation_id,
    githubRepoId: input.github_repo_id,
  };
}

function issueAddressOf(input: RepositoryInput & { number: number }) {
  return { ...repositoryOf(input), number: input.number };
}
