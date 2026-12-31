import { Inject, Injectable } from '@nestjs/common';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { Clock, Duration } from '@oppenheimer/backend-core';
import type { AutomationId } from '@oppenheimer/shared';
import { type AutomationRunStatus, RUN_HISTORY_DAYS } from '@oppenheimer/shared/automations';
import {
  AUTOMATION_REPOSITORY,
  AUTOMATION_RUN_REPOSITORY,
  AUTOMATION_WEBHOOK_REPOSITORY,
} from '../automations.di-tokens';
import type { AutomationRepositoryPort } from '../database/automation.repository.port';
import type { AutomationRunRepositoryPort } from '../database/automation-run.repository.port';
import type { AutomationWebhookRepositoryPort } from '../database/automation-webhook.repository.port';
import type {
  AutomationListFilter,
  AutomationListing,
  AutomationPage,
} from '../domain/automation-read.types';

/** What a list reads beside its rows: the run statuses its digests count, and whether it shows webhook URLs. */
export interface ListingOptions {
  statuses?: readonly AutomationRunStatus[];
  webhooks?: boolean;
}

/**
 * Every list of automations is its rows and what their runs say: whether one
 * is running, how many ran in the window and the last six, and, for routines,
 * their webhook URLs. The same few queries however long the list.
 */
@Injectable()
export class AutomationListingResolver {
  constructor(
    @Inject(AUTOMATION_REPOSITORY)
    private readonly automations: AutomationRepositoryPort,
    @Inject(AUTOMATION_RUN_REPOSITORY)
    private readonly runs: AutomationRunRepositoryPort,
    @Inject(AUTOMATION_WEBHOOK_REPOSITORY)
    private readonly webhooks: AutomationWebhookRepositoryPort,
    private readonly clock: Clock,
  ) {}

  /** One page of the filter, with its total, the pills' counts and the facets of its kind. */
  async page(
    scope: AccessScope,
    filter: AutomationListFilter,
    page: { page: number; limit: number },
    options: ListingOptions = {},
  ): Promise<AutomationPage> {
    const [rows, facets] = await Promise.all([
      this.automations.page(scope, filter, page),
      this.automations.facets(scope, filter.runTarget),
    ]);
    const listing = await this.listing(scope, rows.items, options);
    return { ...listing, total: rows.total, counts: rows.counts, facets };
  }

  /** The given automations with their digests, and their webhook URLs when asked. */
  async listing(
    scope: AccessScope,
    automations: AutomationListing['automations'],
    { statuses, webhooks = false }: ListingOptions = {},
  ): Promise<AutomationListing> {
    const since = this.clock.now().subtract(Duration.days(RUN_HISTORY_DAYS)).toDate();
    const ids = automations.map((automation) => automation.id);
    const [digests, views] = await Promise.all([
      this.runs.digests(scope, ids, since, statuses),
      webhooks ? this.webhookViews(scope, ids) : undefined,
    ]);
    return views ? { automations, digests, webhooks: views } : { automations, digests };
  }

  private async webhookViews(
    scope: AccessScope,
    ids: AutomationId[],
  ): Promise<NonNullable<AutomationListing['webhooks']>> {
    return scope.organizationId ? this.webhooks.findViews(scope.organizationId, ids) : new Map();
  }
}
