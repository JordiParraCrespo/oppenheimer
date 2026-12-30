import { Inject, Injectable } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { ClaudeRemoteControlChangedDomainEvent } from '../../../profile/domain/events/claude-remote-control-changed.domain-event';
import { HOST_REMOTE_CONTROL } from '../../hosts.di-tokens';
import type { HostRemoteControlPort } from '../settings/host-remote-control.port';

/** The fields of the event this handler reads, as the outbox delivers them. */
type Changed = Pick<ClaudeRemoteControlChangedDomainEvent, 'aggregateId'>;

/**
 * Sends the account's "Show sessions in the Claude app" to every host of it
 * online now, as the switch reads when this runs rather than as the event
 * carried it: deliveries are at least once and unordered, so a retried "on"
 * after a later "off" sends off, and a redelivery repeats the current value.
 */
@Injectable()
export class ClaudeRemoteControlChangedDomainEventHandler {
  constructor(
    @Inject(HOST_REMOTE_CONTROL)
    private readonly remoteControl: HostRemoteControlPort,
  ) {}

  @OnEvent(ClaudeRemoteControlChangedDomainEvent.name, { suppressErrors: false })
  async handle(event: Changed): Promise<void> {
    await this.remoteControl.sendToOwner(event.aggregateId);
  }
}
