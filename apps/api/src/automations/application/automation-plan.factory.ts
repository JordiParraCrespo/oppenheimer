import { Inject, Injectable } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { type AccessScope, requireTenant } from '@oppenheimer/backend-authz';
import { AppError, requireFound } from '@oppenheimer/backend-core';
import type { AutomationRepositoryInputDto, TriggerInputDto } from '@oppenheimer/shared';
import { type AutomationPlace, automationPlaceFits } from '@oppenheimer/shared/automations';
import type { RepositoryAccessPort } from '../../github/application/repositories/repository-access.port';
import { REPOSITORY_ACCESS } from '../../github/github.di-tokens';
import type { HostAccessPort } from '../../hosts/application/access/host-access.port';
import { HOST_ACCESS } from '../../hosts/hosts.di-tokens';
import type { GmailConnectionEntity } from '../../mail/domain/gmail-connection.entity';
import { MailErrors } from '../../mail/domain/mail.errors';
import { FindGmailConnectionQuery } from '../../mail/queries/find-gmail-connection/find-gmail-connection.query';
import type { ProjectLookupPort } from '../../projects/application/project-lookup.port';
import { PROJECT_LOOKUP } from '../../projects/projects.di-tokens';
import {
  SLACK_CHANNEL_ACCESS_TEXT,
  type SlackChannelsCheck,
} from '../../slack/domain/slack-channel-watch.policy';
import { CheckSlackChannelsQuery } from '../../slack/queries/check-slack-channels/check-slack-channels.query';
import type { AutomationEntity } from '../domain/automation.entity';
import type { AutomationRepository, AutomationTriggerProps } from '../domain/automation.types';
import { automationAgentSupported } from '../domain/automation-agent.policy';
import {
  neverFires,
  rebindSlackTriggers,
  slackAccountOf,
  slackChannelsOf,
  triggerFromInput,
} from '../domain/triggers/trigger-config.policy';
import {
  AutomationAgentUnsupportedError,
  AutomationMailAccountUnavailableError,
  AutomationProjectUnavailableError,
  AutomationSlackChannelUnavailableError,
  AutomationTriggerNeverFiresError,
} from './automation-errors.factory';

/**
 * Confirms what an editor save names, through the ports of the modules that
 * own it, and turns the editor's words into what is stored. Every check is the
 * caller's: a project they can see and that holds work, repositories their
 * workspace's installations reach, a host they may use, an agent that can run
 * unattended, triggers that will fire.
 */
@Injectable()
export class AutomationPlanFactory {
  constructor(
    @Inject(PROJECT_LOOKUP)
    private readonly projects: ProjectLookupPort,
    @Inject(REPOSITORY_ACCESS)
    private readonly repositories: RepositoryAccessPort,
    @Inject(HOST_ACCESS)
    private readonly hosts: HostAccessPort,
    private readonly queryBus: QueryBus,
  ) {}

  async assertProject(scope: AccessScope, projectId: string): Promise<void> {
    const found = await this.projects.findOneById(scope, projectId);
    const project = requireFound(found, AutomationProjectUnavailableError);
    if (project.isArchived || project.isUnassigned) {
      throw new AutomationProjectUnavailableError({
        detail: project.isArchived ? 'The project is archived' : 'Unassigned holds no automations',
      });
    }
  }

  async resolveRepositories(
    scope: AccessScope,
    inputs: readonly AutomationRepositoryInputDto[],
  ): Promise<AutomationRepository[]> {
    const resolved: AutomationRepository[] = [];
    for (const input of inputs) {
      const repository = await this.repositories.repositoryOf(
        scope,
        input.installationId,
        input.githubRepoId,
      );
      resolved.push({
        installationId: input.installationId,
        githubRepoId: String(input.githubRepoId),
        fullName: repository.fullName,
      });
    }
    return resolved;
  }

  /**
   * Where a run's session runs, as the revision will hold it: the place, the
   * agent and the host agree (a vendor runs its own agent with no host,
   * Claude Code's cloud runs Claude Code from a host), the host is one the
   * caller may use, and an agent on a host can run unattended.
   */
  async assertWhere(
    scope: AccessScope,
    where: { place: AutomationPlace; agent: string; hostId: string | null },
  ): Promise<void> {
    if (!automationPlaceFits(where)) {
      throw new AutomationAgentUnsupportedError({
        detail: `${where.agent} cannot run in ${where.place} ${where.hostId ? 'from a host' : 'with no host'}`,
      });
    }
    if (where.place === 'host') this.assertAgent(where.agent);
    if (where.hostId) await this.hosts.assertUsable(scope, where.hostId);
  }

  private assertAgent(agent: string): void {
    if (!automationAgentSupported(agent)) {
      throw new AutomationAgentUnsupportedError({
        detail: `${agent} has no unattended mode`,
      });
    }
  }

  /**
   * Each mail trigger watches one of the owner's own connected Gmail accounts,
   * and an active one: a routine never reads someone else's mailbox.
   */
  async assertMailAccounts(scope: AccessScope, inputs: readonly TriggerInputDto[]): Promise<void> {
    for (const input of inputs) {
      if (input.source !== 'gmail') continue;
      const connection = await this.queryBus
        .execute<FindGmailConnectionQuery, GmailConnectionEntity>(
          new FindGmailConnectionQuery({ scope, id: input.connectionId }),
        )
        // Only "not yours or not there" is a refusal; any other failure surfaces as itself.
        .catch((error: unknown) => {
          if (error instanceof AppError && error.code === MailErrors.GMAIL_NOT_CONNECTED.code) {
            return null;
          }
          throw error;
        });
      if (!connection?.isActive) {
        throw new AutomationMailAccountUnavailableError({
          detail: `No connected Gmail account of yours has the id ${input.connectionId}`,
        });
      }
    }
  }

  /**
   * Each Slack trigger watches channels its bot's own Slack app is connected
   * and in, asked of Slack now: a routine is never saved to watch a channel
   * it would hear nothing from. The answer is the app the triggers are
   * stored against; null when no trigger is Slack's.
   */
  async assertSlackChannels(
    scope: AccessScope,
    botId: string,
    inputs: readonly TriggerInputDto[],
  ): Promise<string | null> {
    const channels = [
      ...new Set(inputs.flatMap((input) => (input.source === 'slack' ? input.channels : []))),
    ];
    return channels.length === 0 ? null : this.readableSlackApp(scope, botId, channels);
  }

  /**
   * A routine about to be resumed, when it watches Slack channels: its bot's
   * app is asked again whether it can read each one (`AUTOMATIONS_016`
   * otherwise, and it stays paused), and its triggers move to the app the bot
   * has now. An app disconnected and connected again is a new app, whose
   * messages a trigger still naming the old one would never hear.
   */
  async rebindSlackOnResume(scope: AccessScope, automation: AutomationEntity, now: Date) {
    const { target } = automation;
    if (target.kind !== 'bot') return;
    const channels = slackChannelsOf(automation.triggers);
    if (channels.length === 0) return;
    const accountId = await this.readableSlackApp(scope, target.botId, channels);
    const moved = automation.triggers.some((trigger) => {
      const account = slackAccountOf(trigger);
      return account !== undefined && account !== accountId;
    });
    if (moved) {
      automation.change({ triggers: rebindSlackTriggers(automation.triggers, accountId) }, now);
    }
  }

  private async readableSlackApp(
    scope: AccessScope,
    botId: string,
    channels: readonly string[],
  ): Promise<string> {
    requireTenant(scope);
    const check = await this.queryBus.execute<CheckSlackChannelsQuery, SlackChannelsCheck>(
      new CheckSlackChannelsQuery({ organizationId: scope.organizationId, botId, channels }),
    );
    const refused = check.channels.filter((channel) => channel.access !== 'readable');
    if (!check.accountId || refused.length > 0) {
      throw new AutomationSlackChannelUnavailableError({
        detail: refused
          .map(({ channel, name, access }) => {
            const why = access === 'readable' ? '' : SLACK_CHANNEL_ACCESS_TEXT[access];
            return `${name ? `#${name} (${channel})` : channel}: ${why}`;
          })
          .join('; '),
        extensions: {
          channels: refused.map(({ channel, access }) => ({ channel, access })),
        },
      });
    }
    return check.accountId;
  }

  triggers(
    inputs: readonly TriggerInputDto[],
    now: Date,
    slackAccountId: string | null = null,
  ): AutomationTriggerProps[] {
    const triggers = inputs.map((input, position) =>
      triggerFromInput(input, position, slackAccountId),
    );
    if (triggers.some((trigger) => neverFires(trigger, now))) {
      throw new AutomationTriggerNeverFiresError({
        detail: 'A schedule trigger has no time left to fire at',
      });
    }
    return triggers;
  }
}
