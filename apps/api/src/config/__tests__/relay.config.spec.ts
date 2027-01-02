import { ICE_SERVERS_MAX } from '@oppenheimer/shared/protocol';
import { afterEach, describe, expect, it } from 'vitest';
import { relayConfig } from '../relay.config';

function withIceServers(value: string | undefined) {
  if (value === undefined) delete process.env.RELAY_ICE_SERVERS;
  else process.env.RELAY_ICE_SERVERS = value;
  return relayConfig();
}

describe('relayConfig', () => {
  afterEach(() => {
    delete process.env.RELAY_ICE_SERVERS;
  });

  it('has no ICE servers by default, which leaves only host candidates', () => {
    expect(withIceServers(undefined).iceServers).toEqual([]);
    expect(withIceServers('').iceServers).toEqual([]);
  });

  it('reads a comma-separated list of STUN and TURN URLs', () => {
    expect(
      withIceServers('stun:stun.example.com:3478, turns:turn.example.com:5349').iceServers,
    ).toEqual(['stun:stun.example.com:3478', 'turns:turn.example.com:5349']);
  });

  it('refuses to boot on something that is not an ICE server, naming the variable', () => {
    expect(() => withIceServers('https://stun.example.com')).toThrow(/RELAY_ICE_SERVERS/);
  });

  // What breaks it: a list longer than `attached` and the runner's offer carry, found out at a session's first attach.
  it('boots with eight ICE servers and refuses nine', () => {
    const servers = (count: number) =>
      Array.from({ length: count }, (_, index) => `stun:s${index}.example.com:3478`).join(',');
    expect(ICE_SERVERS_MAX).toBe(8);
    expect(withIceServers(servers(8)).iceServers).toHaveLength(8);
    expect(() => withIceServers(servers(9))).toThrow(/RELAY_ICE_SERVERS.*at most 8 ICE servers/s);
  });
});
