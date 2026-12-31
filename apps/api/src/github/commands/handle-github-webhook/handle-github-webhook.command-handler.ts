import { Inject, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CommandBus, CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { Clock } from '@oppenheimer/backend-core';
import { ReceiveInboundDeliveryCommand } from '../../../inbound-events/commands/receive-inbound-delivery/receive-inbound-delivery.command';
import {
  GithubAppNotConfiguredError,
  GithubWebhookSignatureInvalidError,
} from '../../application/github-errors.factory';
import type { PullRequestTouchesPort } from '../../application/pull-requests/pull-request-touches.port';
import type { GithubInstallationRepositoryPort } from '../../database/github-installation.repository.port';
import { PullRequestTouchedDomainEvent } from '../../domain/events/pull-request-touched.domain-event';
import { GITHUB_INSTALLATION_REPOSITORY, PULL_REQUEST_TOUCHES } from '../../github.di-tokens';
import { pullRequestTouchOf } from '../../infrastructure/github-pull-touch.util';
import {
  installationStatusChange,
  parseDeliveryBody,
  parseInstallationEvent,
  payloadDigest,
  verifyWebhookSignature,
} from '../../infrastructure/github-webhook.util';
import { HandleGithubWebhookCommand } from './handle-github-webhook.command';

/**
 * The App's one webhook endpoint, verified once, then split in two.
 * `installation` (suspend, unsuspend, uninstall) is this module's own; see
 * `github-webhook.util.ts`. Every other event goes to the inbound-events hub,
 * keyed by GitHub's delivery id and normalized for automations: one endpoint
 * and one secret for the App, whatever consumes its events. A delivery that
 * moved a pull request is also announced (`PullRequestTouchedDomainEvent`),
 * for the stored queue to read it again.
 */
@CommandHandler(HandleGithubWebhookCommand)
export class HandleGithubWebhookCommandHandler
  implements ICommandHandler<HandleGithubWebhookCommand, void>
{
  private readonly logger = new Logger(HandleGithubWebhookCommandHandler.name);

  constructor(
    @Inject(GITHUB_INSTALLATION_REPOSITORY)
    private readonly installations: GithubInstallationRepositoryPort,
    private readonly configService: ConfigService,
    private readonly commandBus: CommandBus,
    @Inject(PULL_REQUEST_TOUCHES)
    private readonly touches: PullRequestTouchesPort,
    private readonly clock: Clock,
  ) {}

  async execute(command: HandleGithubWebhookCommand): Promise<void> {
    if (!this.webhookSecret) {
      throw new GithubAppNotConfiguredError({
        detail: 'Set GITHUB_APP_WEBHOOK_SECRET before pointing GitHub at this endpoint.',
      });
    }
    if (!verifyWebhookSignature(this.webhookSecret, command.payload, command.signature)) {
      throw new GithubWebhookSignatureInvalidError();
    }

    if (command.event !== 'installation') {
      const body = parseDeliveryBody(command.payload);
      if (!body) return;
      await this.handToHub(command, body);
      // A hint for the stored queue, which reads GitHub again: a listener's
      // failure is the outbox's to deliver again, never the delivery's.
      const touch = pullRequestTouchOf(command.event, body);
      if (touch) {
        const aggregateId = String(touch.githubRepoId);
        await this.touches.announce(new PullRequestTouchedDomainEvent({ aggregateId, ...touch }));
      }
      return;
    }

    const delivery = parseInstallationEvent(command.event, command.payload);
    if (delivery.type === 'ignored') return;

    const facts = { githubInstallationId: delivery.githubInstallationId, action: delivery.action };
    if (!delivery.occurredAt) {
      this.logger.warn({ message: 'Installation webhook has no time; using receipt', ...facts });
    }
    const now = this.clock.now().toDate();
    const change = installationStatusChange(delivery, now);
    const result = await this.installations.applyStatusChange(change, now);

    if (result === 'missing') {
      this.logger.warn({
        message: 'Ignoring an installation webhook for an installation no workspace holds',
        ...facts,
      });
    } else if (result === 'stale') {
      this.logger.log({ message: 'Ignoring an out-of-order installation webhook', ...facts });
    }
  }

  /**
   * A verified delivery the hub stores and normalizes. A body that is not a
   * JSON object is dropped. The digest is of the raw bytes (see
   * `payloadDigest`): the same signed bytes are one delivery, whatever id the
   * unsigned `X-GitHub-Delivery` header claims.
   */
  private async handToHub(
    command: HandleGithubWebhookCommand,
    body: Record<string, unknown>,
  ): Promise<void> {
    await this.commandBus.execute(
      new ReceiveInboundDeliveryCommand({
        source: 'github',
        deliveryId: command.deliveryId,
        eventName: command.event,
        payload: body,
        payloadDigest: payloadDigest(command.payload),
        metadata: { correlationId: command.metadata.correlationId },
      }),
    );
  }

  private get webhookSecret(): string | undefined {
    return this.configService.get<string>('githubApp.webhookSecret');
  }
}
