import { describe, expect, it } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import { encodeTimelineCursor } from '../domain/host-timeline-cursor.policy';
import { HostPairingTokenEntity } from '../domain/pairing/host-pairing-token.entity';
import { HostMetadataResponseMapper } from '../dtos/host-metadata-response.mapper';
import { HostPairingTokenResponseMapper } from '../dtos/host-pairing-token-response.mapper';
import { HostResponseMapper } from '../dtos/host-response.mapper';
import { pairedHost } from './host-rows.spec-support';

/**
 * What the pairing dialog and a host's timeline read. What breaks them: the
 * command to paste missing from the one answer that carries it, or the
 * token's digest on the wire.
 */
const mapper = new HostPairingTokenResponseMapper();
const token = HostPairingTokenEntity.mint({
  ownerUserId: testId('user-1'),
  issuedVerified: true,
  intendedName: 'studio',
  tokenHash: 'digest',
  prefix: 'opp_pt_ab',
  expiresAt: new Date('2026-12-07T10:00:00Z'),
  createdFromIp: null,
});

describe('a pairing token', () => {
  it('is minted with what to paste on the machine, and never its digest', () => {
    const paste = {
      installCommand: 'curl | sh',
      installScriptSha256: null,
      agentPrompt: 'Pair this machine',
    };
    const answer = mapper.toMintedResponse({ token, ...paste });
    expect(answer).toStrictEqual({ ...mapper.toResponse(token), ...paste });
    expect(JSON.stringify(answer)).not.toContain('digest');
  });

  it('is read beside the host it paired, null until a runner spent it', () => {
    expect(mapper.toStatusResponse(token, null)).toStrictEqual({
      ...mapper.toResponse(token),
      host: null,
    });

    const host = new HostResponseMapper().toResponse(pairedHost(testId('host-1')));
    const paired = mapper.toStatusResponse(token, host);
    expect(paired).toStrictEqual({ ...mapper.toResponse(token), host });
    expect(paired.host).toMatchObject({ id: 'host-1', name: 'Dev box' });
  });
});

describe('a page of a host’s timeline', () => {
  it('is its entries as they were read, with the cursor of the older page', () => {
    const occurredAt = new Date('2026-12-07T09:00:00Z');
    const entry = { id: '7', kind: 'renamed' as const, payload: { a: 1 }, occurredAt };
    const next = { occurredAt, id: '7' };
    expect(
      HostMetadataResponseMapper.toTimelinePageResponse({ entries: [entry], next }),
    ).toStrictEqual({
      entries: [{ ...entry, occurredAt: occurredAt.toISOString() }],
      next: encodeTimelineCursor(next),
    });
  });
});
