import { Inject, Injectable } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { ClaudeRemoteControlChangedDomainEvent } from '../../../profile/domain/events/claude-remote-control-changed.domain-event';
import { HOST_REMOTE_CONTROL } from '../../hosts.di-tokens';
import type { HostRemoteControlPort } from '../host-remote-control.port';

/** The fields of the event this handler reads, as the outbox delivers them. */
type Changed = Pick<ClaudeRemoteControlChangedDomainEvent, 'aggregateId' | 'enabled'>;

/**
 * Sends the account's new "Show sessions in the Claude app" to every host of
 * it online now. Idempotent: a redelivered event writes the same switch again.
 */
@Injectable()
export class ClaudeRemoteControlChangedDomainEventHandler {
  constructor(
    @Inject(HOST_REMOTE_CONTROL)
    private readonly remoteControl: HostRemoteControlPort,
  ) {}

  @OnEvent(ClaudeRemoteControlChangedDomainEvent.name)
  async handle(event: Changed): Promise<void> {
    await this.remoteControl.sendToOwner(event.aggregateId, event.enabled);
  }
}
