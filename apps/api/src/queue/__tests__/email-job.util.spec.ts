import { describe, expect, it } from 'vitest';
import { readEmailJob } from '../infrastructure/email-job.util';

const TO = 'ana@example.com';
const URL = 'https://example.com/open';

const HOST_PAIRED = {
  to: TO,
  hostId: 'host-1',
  hostName: 'Dev box',
  fingerprint: 'abcdef',
  url: URL,
};
const HOST_NETWORK_CHANGED = {
  to: TO,
  hostId: 'host-1',
  hostName: 'optimus',
  fromNetwork: {},
  toNetwork: { ip: '198.51.100.9' },
  url: URL,
};

/**
 * What the email worker accepts from Redis. A schema stricter than the reader
 * it replaced would refuse a security notice that was already queued and used
 * to be sent. The jobs its producers write today go through a real queue in
 * `email-dispatch.integration.spec.ts`.
 */
describe('readEmailJob', () => {
  it.each([
    ['password-reset', { to: TO, url: URL }],
    ['email-verification', { to: 'root@localhost', url: '/verify?token=1' }],
    ['welcome', { to: TO, name: ' ', addedLater: { nested: true } }],
    [
      'invitation',
      { to: TO, organizationName: 'Acme', inviterName: 'Adri', role: 'custom', url: URL },
    ],
    ['host-paired', HOST_PAIRED],
    ['host-paired', { ...HOST_PAIRED, hostname: '', os: 5 }],
    ['host-network-changed', HOST_NETWORK_CHANGED],
    ['host-network-changed', { ...HOST_NETWORK_CHANGED, fromNetwork: { city: 3, asnOrg: null } }],
  ])('reads a %s job with the least it can be sent with', (name, data) => {
    expect(readEmailJob(name, data).recipient.to).toBe(data.to);
  });

  it.each([undefined, null, '', 7])('reads a user id of %j as an unknown account', (userId) => {
    const { recipient } = readEmailJob('welcome', { to: TO, name: 'Ana', userId });

    expect(recipient.userId).toBeNull();
  });

  it.each([
    ['password-reset', { to: TO, url: '' }, 'url'],
    ['email-verification', { url: URL }, 'to'],
    ['welcome', { to: TO, name: null }, 'name'],
    ['invitation', { to: TO }, 'organizationName, inviterName, role, url'],
    ['host-paired', { ...HOST_PAIRED, fingerprint: 1, hostId: '' }, 'hostId, fingerprint'],
    ['host-network-changed', { ...HOST_NETWORK_CHANGED, fromNetwork: null }, 'fromNetwork'],
    ['welcome', undefined, 'payload'],
    ['welcome', [TO], 'payload'],
  ])('refuses a %s job it cannot write, naming only the fields', (name, data, fields) => {
    expect(() => readEmailJob(name, data)).toThrow(
      expect.objectContaining({
        name: 'EmailJobRefusedError',
        message: `Email job refused: invalid ${fields}`,
      }),
    );
  });

  it.each(['magic-link', 'Welcome', '', 'constructor', '__proto__', 'toString'])(
    'refuses the job name %j',
    (name) => {
      expect(() => readEmailJob(name, { to: TO, name: 'Ana', url: URL })).toThrow(
        'Email job refused: unknown job name',
      );
    },
  );
});
