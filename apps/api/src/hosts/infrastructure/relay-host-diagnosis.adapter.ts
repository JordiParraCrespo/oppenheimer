import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { HostId } from '@oppenheimer/shared';
import type { HostDiagnoseMessage } from '@oppenheimer/shared/protocol';
import type { LinkRegistryPort } from '../../links/application/link-registry.port';
import type { LinkRepliesPort } from '../../links/application/link-replies.port';
import { LINK_REGISTRY, LINK_REPLIES } from '../../links/links.di-tokens';
import type {
  HostDiagnosisOutcome,
  HostDiagnosisPort,
} from '../application/diagnosis/host-diagnosis.port';

/** The runner gives each of its checks ten seconds and makes them side by side. */
export const HOST_DIAGNOSIS_REPLY_MS = 15_000;

/**
 * `HostDiagnosisPort` over the runner link: `host.diagnose`, then the
 * `host.diagnosis` or `command.failed` that names it. Sent only to a runner
 * whose hello named `host.diagnose`; an older one would never answer.
 */
@Injectable()
export class RelayHostDiagnosisAdapter implements HostDiagnosisPort {
  constructor(
    @Inject(LINK_REGISTRY)
    private readonly links: LinkRegistryPort,
    @Inject(LINK_REPLIES)
    private readonly replies: LinkRepliesPort,
  ) {}

  async diagnose(hostId: HostId): Promise<HostDiagnosisOutcome> {
    const link = this.links.find(hostId);
    if (!link) return { kind: 'host_offline' };
    if (!link.capabilities.includes('host.diagnose')) return { kind: 'not_supported' };

    const message: HostDiagnoseMessage = { type: 'host.diagnose', commandId: randomUUID() };
    // Waiting before sending, so an answer faster than this line cannot be missed.
    const pending = this.replies.expect(hostId, message.commandId, HOST_DIAGNOSIS_REPLY_MS);
    if (!link.send(message)) {
      pending.cancel();
      return { kind: 'host_offline' };
    }
    const reply = await pending.reply;
    if (!reply) return { kind: 'timed_out' };
    if (reply.type === 'command.failed') {
      return { kind: 'failed', code: reply.code, detail: reply.detail };
    }
    if (reply.type !== 'host.diagnosis') return { kind: 'failed', code: 'UNEXPECTED_REPLY' };
    return { kind: 'diagnosed', findings: reply.findings };
  }
}
